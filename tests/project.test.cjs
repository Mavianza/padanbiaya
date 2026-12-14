const test=require("node:test");
const assert=require("node:assert/strict");
const S=require("../src/solver.js");
const P=require("../src/project.js");

test("draf dan JSON model round-trip tanpa mengubah data",()=>{
  const m=P.demo();
  const d=P.toDraft(m);
  assert.equal(d.costs[0][3],"X");
  assert.deepEqual(P.fromDraft(d),m);
  assert.deepEqual(P.parseJSON("\uFEFF"+P.modelJSON(m)),m);
});

test("input angka ketat; X, × dan kosong berarti terlarang",()=>{
  for(const x of ["X","x"," × ","","  "]) assert.equal(P.parseCell(x,1,2),null);
  for(const [x,v] of [["0",0],[" 0001 ",1],["1000000",1000000]]) assert.equal(P.parseCell(x,0,0),v);
  for(const x of ["-1","1.2","1e3","0x10","1,000","1000001","Infinity","12345678",1]) {
    assert.throws(()=>P.parseCell(x,1,2),S.InputError);
  }
});

test("resize menjaga irisan dan memberi X pada sel baru",()=>{
  const initial=P.toDraft(P.demo());
  const grown=P.resized(initial,6,7);
  assert.equal(grown.costs[0][1],"2");
  assert.equal(grown.costs[5][6],"X");
  assert.equal(grown.costs[1][6],"X");
  const cut=P.resized(grown,4,5);
  assert.deepEqual(cut,initial);
  assert.throws(()=>P.resized(initial,0,5),S.InputError);
});

test("model invalid atau JSON terlalu besar ditolak sebelum penyimpanan",()=>{
  for(const raw of ["{","[]", JSON.stringify({...P.demo(),version:3})," ".repeat(P.MAX_JSON_BYTES+1)])
    assert.throws(()=>P.parseJSON(raw),S.InputError);
  const data=new Map();
  const store={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
  const first=P.demo();
  assert.equal(P.saveStored(store,first),true);
  assert.deepEqual(P.readStored(store).model,first);
  assert.throws(()=>P.saveStored(store,{...first,rows:[]}),S.InputError);
  assert.deepEqual(P.readStored(store).model,first);
});

test("penyimpanan diblokir atau rusak ditangani tanpa menghambat solver",()=>{
  const denied={getItem(){throw Error("blocked")},setItem(){throw Error("quota")}};
  assert.equal(P.saveStored(denied,P.demo()),false);
  assert.equal(P.readStored(denied).model,null);
  assert.ok(P.readStored({getItem:()=>"bad"}).error);
  assert.equal(P.readStored({getItem:()=>null}).error,null);
  assert.equal(S.solve(P.demo()).total,13);
});

test("CSV berisi hasil optimum dan melindungi label seperti formula",()=>{
  const model={version:1,objective:"min",rows:["=SUM(1;2)",'A"B'],columns:["@T","+T"],costs:[[0,10],[10,3]]};
  const result=S.solve(model), csv=P.assignmentCSV(model,result);
  assert.ok(csv.startsWith("\uFEFFpersonel,tugas,nilai,tujuan\r\n"));
  assert.ok(csv.includes("\"'=SUM(1;2)\",\"'@T\",0,min"));
  assert.ok(csv.includes("\"A\"\"B\",\"'+T\",3,min"));
  assert.throws(()=>P.assignmentCSV(P.demo(true),S.solve(P.demo(true))),S.InputError);
});

test("laporan JSON memuat model, matriks slack dan bukti yang diverifikasi",()=>{
  for(const failed of [false,true]){
    const input=P.demo(failed),outcome=S.solve(input),report=JSON.parse(P.reportJSON(input,outcome));
    assert.equal(report.format,"padanbiaya-report-v1");
    assert.deepEqual(report.model,input);
    assert.equal(S.verifyResult(report.model,report.result).valid,true);
    assert.equal(report.proof.valid,true);
    assert.equal(report.reducedCosts===null,failed);
    if(!failed)assert.deepEqual(report.reducedCosts,S.slacks(input,outcome));
  }
});

test("ekspor menolak hasil yang tidak cocok dengan model",()=>{
  const m=P.demo(),r=S.solve(m);
  const changed=structuredClone(m);changed.costs[0][r.assignment[0]]+=10;
  assert.throws(()=>P.assignmentCSV(changed,r),S.InputError);
  assert.throws(()=>P.reportJSON(changed,r),S.InputError);
});

test("verifikasi ulang laporan bukan hanya membaca flag valid",()=>{
  for(const failed of [false,true]){
    const m=P.demo(failed),r=S.solve(m);
    const txt=P.reportJSON(m,r);
    assert.equal(P.verifyReport(txt).valid,true);
    const corrupt=JSON.parse(txt);
    if(failed)corrupt.result.witness.deficit+=1;
    else corrupt.result.u[0]+=1;
    assert.throws(()=>P.verifyReport(JSON.stringify(corrupt)),S.InputError);
    const summary=JSON.parse(txt);summary.proof.valid=false;
    assert.throws(()=>P.verifyReport(JSON.stringify(summary)),S.InputError);
    if(!failed){
      const slack=JSON.parse(txt);slack.reducedCosts[0][0]+=1;
      assert.throws(()=>P.verifyReport(JSON.stringify(slack)),S.InputError);
    }
  }
});

test("CLI verifikator menerima bukti asli dan menolak bukti rusak",()=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const {spawnSync}=require("node:child_process");
  const work=fs.mkdtempSync(path.join(os.tmpdir(),"padan-verify-"));
  try{
    const input=P.demo(),r=S.solve(input),file=path.join(work,"bukti asli.json");
    fs.writeFileSync(file,P.reportJSON(input,r));
    const command=[path.join(__dirname,"../scripts/verify-report.cjs"),file];
    const ok=spawnSync(process.execPath,command,{encoding:"utf8"});
    assert.equal(ok.status,0);assert.match(ok.stdout,/SERTIFIKAT VALID.*13/);
    const altered=JSON.parse(fs.readFileSync(file,"utf8"));altered.result.total+=2;
    fs.writeFileSync(file,JSON.stringify(altered));
    const bad=spawnSync(process.execPath,command,{encoding:"utf8"});
    assert.equal(bad.status,1);assert.match(bad.stderr,/VERIFIKASI GAGAL/);
  }finally{fs.rmSync(work,{recursive:true,force:true});}
});
