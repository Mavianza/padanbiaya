const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/solver.js");
const P = require("../src/project.js");

function model(costs, objective = "min") {
  return { version: 1, objective, rows: costs.map((_, i) => "P" + (i + 1)),
    columns: costs[0].map((_, j) => "T" + (j + 1)), costs };
}

function brute(m) {
  let best = null;
  const seen = new Set();
  function dfs(i, total) {
    if (i === m.rows.length) {
      if (best === null || (m.objective === "min" ? total < best : total > best)) best = total;
      return;
    }
    for (let j = 0; j < m.columns.length; j++) {
      if (seen.has(j) || m.costs[i][j] === null) continue;
      seen.add(j);
      dfs(i + 1, total + m.costs[i][j]);
      seen.delete(j);
    }
  }
  if (m.rows.length <= m.columns.length) dfs(0, 0);
  return best;
}

test("contoh persegi panjang: minimum 13, tugas tambahan tidak terpakai", () => {
  const m = P.demo();
  const original = structuredClone(m);
  const r = S.solve(m);
  assert.equal(r.status, "optimal");
  assert.equal(r.total, 13);
  assert.deepEqual(r.assignment, [1,0,2,3]);
  assert.equal(r.bound, 13);
  assert.equal(r.v[4], 0);
  assert.equal(r.steps.length, 4);
  assert.deepEqual(m, original);
  const proof = S.verifyOptimal(m, r);
  assert.equal(proof.valid, true);
  assert.equal(proof.gap, 0);
  assert.equal(proof.constraints, 19);
  const slacks = S.slacks(m, r);
  for (let i = 0; i < m.rows.length; i++) assert.equal(slacks[i][r.assignment[i]], 0);
  assert.equal(slacks[0][3], null);
});

test("maksimum menggunakan offset dan batas atas yang cocok", () => {
  const m = P.demo(); m.objective = "max";
  const r = S.solve(m);
  assert.equal(r.total, 36);
  assert.equal(r.offset, 12);
  assert.equal(r.transformedTotal, 12);
  assert.equal(r.bound, 36);
  assert.equal(r.dual, 12);
  assert.equal(S.verifyResult(m, r).valid, true);
  assert.equal(r.total, m.rows.length * r.offset - r.dual);
  assert.equal(r.total, brute(m));
});

test("jalur augmentasi mengganti pasangan sebelumnya, bukan greedy", () => {
  const m = model([[1, 2], [1, 100]]);
  const r = S.solve(m);
  assert.deepEqual(r.assignment, [1,0]);
  assert.equal(r.total, 3);
  assert.equal(r.steps[1].path.length, 2);
  assert.deepEqual(r.steps[1].path, [{ row: 1, column: 0 }, { row: 0, column: 1 }]);
  assert.equal(S.verifyResult(m, r).valid, true);
});

test("seluruh biaya nol, seri menghasilkan penugasan deterministik", () => {
  const m = model(Array.from({length:5}, () => Array(7).fill(0)));
  const r = S.solve(m);
  assert.equal(r.total, 0);
  assert.deepEqual(r.assignment, [0,1,2,3,4]);
  for (let i=0;i<20;i++) assert.deepEqual(S.solve(m), r);
  assert.equal(S.verifyResult(m, r).valid, true);
  m.objective = "max";
  assert.equal(S.solve(m).total, 0);
});

test("pasangan terlarang tidak dipakai bahkan jika nilai lain maksimum", () => {
  const m = model([[null,1000000],[1000000,null]]);
  const r = S.solve(m);
  assert.equal(r.total, 2000000);
  assert.deepEqual(r.assignment,[1,0]);
  assert.equal(S.verifyResult(m,r).valid, true);
});

test("ketidaklayakan Hall 2 personel hanya memiliki 1 tetangga", () => {
  const m = P.demo(true);
  for(const mode of ["min","max"]){
    m.objective=mode;
    const r=S.solve(m);
    assert.equal(r.status,"infeasible");
    assert.deepEqual(r.witness, {rows:[0,1],columns:[0],deficit:1});
    assert.equal(S.verifyHall(m,r).valid,true);
    assert.equal(r.total,undefined);
  }
});

test("baris tanpa pilihan dan lebih banyak personel daripada tugas", () => {
  for (const costs of [[[null,null],[3,4]], [[1],[2],[3]], [[null]]]) {
    const m=model(costs),r=S.solve(m);
    assert.equal(r.status,"infeasible");
    assert.equal(S.verifyHall(m,r).valid,true);
    assert.ok(r.witness.deficit>0);
  }
});

test("batas matriks 12x12 dan nilai 1.000.000 tetap tepat", () => {
  const m=model(Array.from({length:12},(_,i)=>Array.from({length:12},(_,j)=>i===j?1000000:null)));
  for(const objective of ["min","max"]){
    m.objective=objective;
    const r=S.solve(m);
    assert.equal(r.total,12000000);
    assert.equal(S.verifyResult(m,r).valid,true);
    assert.deepEqual(r.assignment,Array.from({length:12},(_,i)=>i));
  }
});

test("verifikator menolak sertifikat optimum yang dimodifikasi", () => {
  const m = P.demo(), r = S.solve(m);
  const changes = [
    x=>x.assignment[0]=x.assignment[1],
    x=>x.assignment[0]=3,
    x=>x.total+=1,
    x=>x.bound+=1,
    x=>x.dual+=1,
    x=>x.u[0]+=1,
    x=>x.v[4]=1,
    x=>x.v[4]=-1,
    x=>x.offset=1,
    x=>x.u[0]=Infinity,
  ];
  for(const modify of changes){
    const altered=structuredClone(r);modify(altered);
    assert.equal(S.verifyOptimal(m,altered).valid,false);
  }
});

test("verifikator menolak saksi Hall palsu", () => {
  const m=P.demo(true), r=S.solve(m);
  for(const witness of [
    {rows:[0,1],columns:[],deficit:2},
    {rows:[0,1],columns:[0,1],deficit:0},
    {rows:[0],columns:[0],deficit:0},
    {rows:[0,0],columns:[0],deficit:1},
    {rows:[0,1],columns:[0],deficit:99},
  ]) assert.equal(S.verifyHall(m,{...r,witness}).valid,false);
});

test("480 matriks berbenih tetap dibandingkan enumerasi lengkap min/max", () => {
  let seed=0x425941;
  const rand=(max)=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%max;};
  let optimal=0, impossible=0;
  for(let t=0;t<480;t++){
    const n=1+rand(6),m=1+rand(6);
    const costs=Array.from({length:n},()=>Array.from({length:m},()=>rand(5)===0?null:rand(31)));
    for(const objective of ["min","max"]){
      const input=model(costs,objective), expected=brute(input), r=S.solve(input);
      if(expected===null){
        impossible++;
        assert.equal(r.status,"infeasible",JSON.stringify(input));
        assert.equal(S.verifyHall(input,r).valid,true);
      }else{
        optimal++;
        assert.equal(r.status,"optimal",JSON.stringify(input));
        assert.equal(r.total,expected,JSON.stringify(input));
        assert.equal(S.verifyOptimal(input,r).valid,true);
      }
    }
  }
  assert.ok(optimal>50 && impossible>50);
});

test("seluruh 729 matriks 2x3 dengan nilai X, 0, 2 diuji untuk kedua tujuan", () => {
  const choices=[null,0,2];
  for(let mask=0;mask<729;mask++){
    let value=mask;
    const costs=Array.from({length:2},()=>Array.from({length:3},()=>{
      const cell=choices[value%3];value=Math.floor(value/3);return cell;
    }));
    for(const objective of ["min","max"]){
      const input=model(costs,objective), expected=brute(input), r=S.solve(input);
      assert.equal(r.status,expected===null?"infeasible":"optimal");
      if(expected!==null)assert.equal(r.total,expected);
      assert.equal(S.verifyResult(input,r).valid,true);
    }
  }
});

test("validasi menolak tipe, dimensi, label ganda NFC dan angka tidak tepat", () => {
  const valid=P.demo();
  assert.equal(S.validateModel({...valid, rows:[" A ","B","C","D"]}).rows[0],"A");
  const variants=[
    null, [], {...valid, version:2}, {...valid, extra:true}, {...valid, objective:"unknown"},
    {...valid, rows:[]}, {...valid, rows:["A","A","C","D"]},
    {...valid, rows:["é","e\u0301","C","D"]}, {...valid, rows:["A","B","C","D\tQ"]},
    {...valid, columns:["A","B","C","D"]}, {...valid, costs:[[]]},
    {...valid, costs:valid.costs.map((r,i)=>i===0?[-1,...r.slice(1)]:r)},
    {...valid, costs:valid.costs.map((r,i)=>i===0?[1.5,...r.slice(1)]:r)},
    {...valid, costs:valid.costs.map((r,i)=>i===0?[1000001,...r.slice(1)]:r)},
    {...valid, costs:valid.costs.map((r,i)=>i===0?["1",...r.slice(1)]:r)},
    {...valid, costs:valid.costs.map((r,i)=>i===0?[NaN,...r.slice(1)]:r)},
  ];
  for(const input of variants) assert.throws(()=>S.validateModel(input),S.InputError);
});
