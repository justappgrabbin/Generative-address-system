import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {SynthiaGenerativeAssembly} from '../src/synthia-generative-assembly.mjs';
import {localPressureVoice} from '../src/response-pressure.mjs';
const morphology={engineOptions:{weightsFile:null}};
const make=(voiceGenerate,responsePressure={})=>new SynthiaGenerativeAssembly({morphology,voiceGenerate,responsePressure});

test('real input + contact tools precede every model call; actual ATO penalizes stronger unsupported relation',async()=>{
  let root; const prompts=[];
  root=make(async raw=>{
    const prompt=JSON.parse(raw); prompts.push(prompt);
    const ledger=root.klein.ledger();
    assert.ok(ledger.some(e=>e.eventType==='response-pressure-input'&&e.witnessed));
    assert.ok(ledger.some(e=>e.evaluationId===prompt.evidence.contact.id&&e.witnessed));
    return prompts.length===1?'Memory creates structure.':'Memory shapes structure. This is a starting point.';
  });
  const out=await root.chat('Memory shapes structure.');
  assert.equal(out.ok,true); assert.equal(out.utterance,'Memory shapes structure. This is a starting point.');
  assert.equal(out.responsePressure.selectedAttempt,2);
  assert.equal(out.responsePressure.claimsVerified,false);
  const [a,b]=out.responsePressure.candidates;
  assert.deepEqual(a.introduced,[['memory','creates','structure']]);
  assert.deepEqual(a.removed,[['memory','shapes','structure']]);
  assert.ok(a.penalty>b.penalty);
  assert.ok(a.ato&&b.ato);
  const ledger=root.klein.ledger();
  for(const c of [a,b])assert.ok(ledger.some(e=>e.evaluationId===c.ato.id&&e.activeToolIds.includes('klein-analogy')));
  assert.deepEqual(prompts[1].previous.introduced,a.introduced);
  assert.ok(out.morphology.outward);
  assert.equal(out.responsePressure.addressBasis,'unresolved');
  // Probe claims never become actual learned tool results.
  assert.ok(!root.toolState.snapshot().graph.relations.some(r=>r.claim?.source==='generated-candidate-not-observed'));
});
test('scores from provider receive measurable pressure; also gates Klein-only route',async()=>{
  let i=0;
  const root=make(async()=>++i===1?{text:'Memory creates structure.',score:0.9}:{text:'Memory shapes structure. This is a starting point.',score:0.7});
  const out=await root.chatKlein('Memory shapes structure.');
  assert.equal(out.responsePressure.scoring,'provider-sequence-score-minus-penalty');
  assert.equal(out.responsePressure.selectedAttempt,2);
  assert.equal(out.responsePressure.candidates[0].adjustedScore,0.9-1);
  assert.ok(!out.morphology);
});
test('invalid or failed generation cannot silently fall through to native wording',async()=>{
  let n=0;
  const root=make(async()=>{if(++n%2===1)throw Error('engine down');return ' ';});
  for(const mode of ['chat','chatKlein']){
    const out=await root[mode]('Memory shapes structure.');
    assert.equal(out.ok,false); assert.equal(out.utterance,null);
    assert.equal(out.responsePressure.reason,'NO_KLEIN_WITNESSED_CANDIDATE');
    assert.ok(out.responsePressure.candidates.every(c=>c.status==='rejected'));
  }
});
test('native processing remains unchanged when provider is not configured',async()=>{
  const root=make(undefined);
  const out=await root.chat('Memory shapes structure.');
  assert.equal(out.ok,true);assert.equal(out.responsePressure,undefined);
  assert.ok(out.utterance.includes('Memory shapes structure.'));
  assert.ok(out.morphology.inward&&out.morphology.outward);
});
test('host local HTTP transport uses explicit loopback, receives prompt and renders selected voice',async()=>{
  const seen=[];
  const mock=http.createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{
    seen.push({url:req.url,body:JSON.parse(body)});
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{message:{content:'Memory shapes structure. This is a starting point.'}}]}));
  });});
  await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));
  try{
    const root=make(localPressureVoice({port:mock.address().port}),{candidates:1});
    const result=await root.chat('Memory shapes structure.');
    assert.equal(result.responsePressure.status,'released');
    assert.equal(seen.length,1);assert.equal(seen[0].url,'/v1/chat/completions');
    assert.equal(JSON.parse(seen[0].body.messages[1].content).message,'Memory shapes structure.');
    assert.equal(result.utterance,'Memory shapes structure. This is a starting point.');
  }finally{await new Promise(resolve=>mock.close(resolve));}
});
test('same body serializes voice turns; no second generation can bypass gate',async()=>{
  let unblock, entered;
  const started=new Promise(r=>entered=r);
  const root=make(async()=>{entered();await new Promise(r=>unblock=r);return 'A test response.';},{candidates:1});
  const pending=root.chat('Memory shapes structure.');
  await started;
  await assert.rejects(root.chatKlein('Another encounter.'),/TURN_PENDING/);
  unblock();assert.equal((await pending).responsePressure.status,'released');
});
test('no complete semantic address is minted from words; malformed asserted canonical address rejected',async()=>{
  const root=make(async()=>{throw Error('must not generate');});
  await assert.rejects(root.chat('Memory shapes structure.',{canonicalAddress:{gate:16}}));
});
