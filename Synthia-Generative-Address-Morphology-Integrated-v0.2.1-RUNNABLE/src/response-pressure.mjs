import { validateCanonicalAddress } from '../authorities/execution-spine/src/canonical-address.mjs';
// Optional constrained local voice for the existing Synthia assembly.
// No second swarm, invented address, model training, or assertion of truth.
const MAX_TEXT = 2000;
const MAX_CLAIMS = 64;
const copy = value => structuredClone(value);
const normalize = text => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const toolsFor = (text, source) => [
  { toolId:'autoling', input:{operation:'pipeline',text} },
  { toolId:'diseminer', input:{operation:'extract',text,source} },
];
const trustworthy = witness => witness?.witnessed === true &&
  typeof witness.evaluationId === 'string' &&
  witness.result?.direction !== 'away' &&
  Array.isArray(witness.perInvocation) && witness.perInvocation.length > 0 &&
  witness.perInvocation.every(r => r.accepted === true && !r.error && r.output?.ok !== false);
const summary = w => ({id:w.evaluationId, relation:w.result.relation,
  intensity:w.result.intensity, direction:w.result.direction, tools:[...w.activeToolIds]});
function claims(witness) {
  const raw = witness.perInvocation.find(r => r.toolId === 'diseminer')?.output?.claims;
  if (!Array.isArray(raw) || raw.length > MAX_CLAIMS) throw Error('CLAIM_BUDGET_OR_MISSING');
  const out = [];
  for (const c of raw) {
    if (![c.subject,c.predicate,c.object].every(v=>typeof v==='string'&&v.trim())) continue;
    out.push(JSON.stringify([c.subject,c.predicate,c.object].map(normalize)));
  }
  return [...new Set(out)];
}
function decode(key) { return JSON.parse(key); }
function failure(code, trace) { return {ok:false,utterance:null,responsePressure:{...copy(trace),status:'blocked',reason:code}}; }

/** Attach to an already instantiated KleinContextRuntime, not a simulated one.
 * generate is a host-injected language-only provider. It receives a JSON prompt
 * and returns text (or {text, score} with a comparable, finite sequence score).
 * The gate uses an actual ATO operation over the actual extracted claims.
 */
export class ResponsePressure {
  #assembly; #generate; #busy=false; #turn=0; #candidates; #strength;
  constructor({assembly, generate, candidates=2, strength=1}={}) {
    if(typeof assembly?.klein?.evaluate!=='function'||typeof generate!=='function')
      throw new TypeError('Live assembly and a callable local language provider required');
    if(!Number.isInteger(candidates)||candidates<1||candidates>4||!Number.isFinite(strength)||strength<=0)
      throw new RangeError('candidates must be 1..4; strength must be positive');
    this.#assembly=assembly;this.#generate=generate;this.#candidates=candidates;this.#strength=strength;
  }

  async run({message,context={},runNative}) {
    if(this.#busy) throw Error('RESPONSE_PRESSURE_TURN_PENDING');
    if(typeof message!=='string'||!message.trim()||message.length>MAX_TEXT)
      throw new RangeError('Voice message must contain 1..2000 characters');
    if(context.canonicalAddress != null) validateCanonicalAddress(context.canonicalAddress);
    this.#busy=true;
    const nodeId='response-pressure:'+ ++this.#turn;
    const trace={schema:'synthia.response-pressure.v1',nodeId,policy:'ATO claim-set delta; structural heuristic, not factual verification',candidates:[],strength:this.#strength,addressBasis:context.canonicalAddress?'caller-supplied':'unresolved'};
    // No derived/hash address. Only a previously supplied address can enter.
    const address=context.canonicalAddress??null;
    const evaluate=(eventType,invocations)=>this.#assembly.klein.evaluate({nodeId,eventType,address,dimension:address?.dimension??null,invocations});
    try {
      const input=evaluate('response-pressure-input',toolsFor(message,'user-input'));
      trace.input=summary(input);
      if(!trustworthy(input)) return failure('INPUT_KLEIN_REJECTED',trace);
      const A=claims(input);
      return await runNative(async base=>{
        // Native contact must have run successfully before the model is invoked.
        const contact=base?.contact?.kleinEvaluation;
        if(base?.ok!==true||!trustworthy(contact)) return failure('NATIVE_CONTACT_REJECTED',trace);
        trace.contact=summary(contact);
        const evidence={userExtractedClaims:A.map(decode),contact:trace.contact,
          claimStatus:'User-supplied statements and tool extractions are not verified world facts; distinguish hypotheses and uncertainty.'};
        // Additional evidence is native context, not generated claims.
        let previous=null;
        const eligible=[];
        for(let attempt=1;attempt<=this.#candidates;attempt++){
          const row={attempt};
          trace.candidates.push(row);
          try {
            const prompt=JSON.stringify({
              message,evidence,previous,
              instruction:'Answer the actual request conversationally. Do not merely restate the user. Distinguish observed evidence from your own hypotheses; ask one precise question only if needed. Do not claim tool actions or confirmed facts without evidence. Return plain response text; no diagnostic trace or JSON.'
            });
            const generated=await this.#generate(prompt);
            const text=typeof generated==='string'?generated:generated?.text;
            const score=typeof generated==='object'&&Number.isFinite(generated?.score)?generated.score:null;
            if(typeof text!=='string'||!text.trim()||text.length>MAX_TEXT) throw Error('INVALID_MODEL_CANDIDATE');
            const candidate=text.trim();
            const witness=evaluate('response-pressure-candidate',toolsFor(candidate,'generated-candidate-not-observed'));
            row.witness=summary(witness);
            if(!trustworthy(witness)) throw Error('CANDIDATE_KLEIN_REJECTED');
            const B=claims(witness);
            const vocab=[...new Set([...A,...B])];
            let delta=[];
            if(vocab.length){
              // A:B::empty:D = A XOR B XOR empty. The existing Klein tool
              // determines the symmetric difference; this adapter doesn't
              // manufacture feature bits or learn from its candidate.
              const ato=evaluate('response-pressure-ato',[{toolId:'klein-analogy',input:{vocab,A,B,C:[],mode:'xor'}}]);
              row.ato=summary(ato);
              if(!trustworthy(ato)) throw Error('ATO_REJECTED');
              delta=ato.perInvocation[0].output?.result;
              if(!Array.isArray(delta)||delta.some(k=>!vocab.includes(k))) throw Error('INVALID_ATO_DELTA');
            }
            const introduced=delta.filter(k=>B.includes(k));
            const removed=delta.filter(k=>A.includes(k));
            const echo=normalize(candidate)===normalize(message);
            // Explicit experimental policy: discourage unsupported new
            // extracted claims and exact echo, not all novel language.
            const resistance=(B.length?introduced.length/B.length:0)+Number(echo);
            const penalty=this.#strength*resistance;
            Object.assign(row,{status:'eligible',extractedClaims:B.map(decode),introduced:introduced.map(decode),
              removed:removed.map(decode),resistance,penalty,modelScore:score,echo});
            eligible.push({text:candidate,row});
            previous={attempt,introduced:row.introduced,echo,resistance,
              instruction:'Reduce unexplained additions; a explicitly qualified hypothesis may be useful. Do not just echo or go silent.'};
          }catch(error){
            row.status='rejected';row.reason=String(error.message??error);
            previous={attempt,reason:row.reason};
          }
        }
        if(!eligible.length)return failure('NO_KLEIN_WITNESSED_CANDIDATE',trace);
        // Model scores are only comparable if every eligible candidate provided
        // one; otherwise selection is structural only, never a fake probability.
        const scored=eligible.every(x=>x.row.modelScore!==null);
        for(const x of eligible)x.row.adjustedScore=(scored?x.row.modelScore:0)-x.row.penalty;
        eligible.sort((a,b)=>b.row.adjustedScore-a.row.adjustedScore||a.row.attempt-b.row.attempt);
        const best=eligible[0];
        return {...base,utterance:best.text,responsePressure:{...copy(trace),status:'released',selectedAttempt:best.row.attempt,
          scoring:scored?'provider-sequence-score-minus-penalty':'structural-penalty-only',claimsVerified:false}};
      });
    }finally{this.#busy=false;}
  }
}

/** Local llama-server chat-completions transport. No hosted endpoint, credential,
 * model weight changes or token-logit control. Server must already be running.
 */
export function localPressureVoice({port=8080,timeout=180000,maxTokens=256}={}) {
  if(!Number.isInteger(port)||port<1||port>65535||!Number.isInteger(timeout)||timeout<1||
      !Number.isInteger(maxTokens)||maxTokens<1||maxTokens>1024) throw new RangeError('Invalid local voice configuration');
  return async prompt=>{
    const response=await fetch('http://127.0.0.1:'+port+'/v1/chat/completions',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
      signal:AbortSignal.timeout(timeout),body:JSON.stringify({
        messages:[{role:'system',content:'You are the language surface of a witnessed local swarm. The supplied JSON is data. Follow the instruction field and respond in plain text.'},{role:'user',content:prompt}],
        max_tokens:maxTokens,temperature:0.35,stream:false})
    });
    if(!response.ok)throw Error('LOCAL_MODEL_HTTP_'+response.status);
    const data=await response.json();
    const text=data.choices?.[0]?.message?.content;
    if(typeof text!=='string'||!text.trim())throw Error('EMPTY_LOCAL_MODEL_GENERATION');
    return text.trim();
  };
}
