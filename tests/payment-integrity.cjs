const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'svaasth-integrity-'));
const compiled = spawnSync(path.join(root, 'node_modules/.bin/tsc'), ['convex/payment_transactions.ts', 'convex/prescriptions.ts', 'convex/patient_management.ts', '--outDir', output, '--module', 'commonjs', '--target', 'es2022', '--moduleResolution', 'node', '--skipLibCheck', '--allowJs', '--esModuleInterop'], { cwd: root, encoding: 'utf8' });
if (compiled.status !== 0) throw new Error(compiled.stdout + compiled.stderr);
fs.mkdirSync(path.join(output, '_generated'), { recursive: true });
fs.writeFileSync(path.join(output, '_generated/server.js'), `const c = require('convex/server'); exports.query = c.queryGeneric; exports.mutation = c.mutationGeneric; exports.internalQuery = c.internalQueryGeneric; exports.internalMutation = c.internalMutationGeneric;`);
fs.symlinkSync(path.join(root, 'node_modules'), path.join(output, 'node_modules'), 'dir');
const { recordBillTransactions } = require(path.join(output, 'payment_transactions.js'));
const { editBill } = require(path.join(output, 'patient_management.js'));
const { create, update } = require(path.join(output, 'prescriptions.js'));
process.on('exit', () => fs.rmSync(output, { recursive: true, force: true }));
function setup() {
 let state={patients:[{_id:'p1',reference_number:'U1'}],opd_queue:[{_id:'q1',queue_id:'visit1',uhid:'U1',status:'Waiting'}], bills:[],prescriptions:[],payment_transactions:[],payment_transaction_audit:[],crown_cutting_register:[],appointments:[]}; let seq=0;
 const db={normalizeId:(table,id)=>id, get:async id=>Object.values(state).flat().find(x=>x._id===id)||null,
 query:table=>{let cond=[]; const chain={withIndex:(_name,fn)=>{const q={eq:(field,val)=>{cond.push([field,val]); return q;}};fn(q);return chain;},collect:async()=>[...(state[table]||[])].filter(x=>cond.every(([k,v])=>x[k]===v)),first:async()=>((state[table]||[]).find(x=>cond.every(([k,v])=>x[k]===v))||null)};return chain;},
 insert:async(table,data)=>{const id=`${table}_${++seq}`;(state[table] ||= []).push({_id:id,_creationTime:seq,...data});return id;}, patch:async(id,data)=>{const row=Object.values(state).flat().find(x=>x._id===id);if(!row)throw Error('missing');Object.assign(row,data);},delete:async()=>{throw Error('should not delete');}};
 async function run(fn,args){const snapshot=structuredClone(state);try{return await fn._handler({db},args)}catch(e){state=snapshot;throw e;}} return {db,run,get:()=>state};
}
(async()=>{
 const a=setup();const rx={patient_name:'Test',phone_number:'1234567890',age:'30',sex:'Male',reference_number:'U1',prescription_date:'2026-12-04',opd_visit_id:'visit1',treatment_done:[{description:'Procedure',quantity:1,unit_price:200}],billing:{patient_id:'p1',consultation_fee:300,discount:0}};
 const id=await a.run(create,rx);assert.equal(a.get().bills[0].total_amount,500);assert.equal(a.get().prescriptions[0].treatment_done[0].description,'Procedure');
 await assert.rejects(a.run(update,{id,treatment_done:[{description:'Changed',quantity:1,unit_price:50}],billing:{patient_id:'p1',consultation_fee:300,discount:999}}));assert.equal(a.get().bills[0].total_amount,500);assert.equal(a.get().prescriptions[0].treatment_done[0].description,'Procedure');
 await a.run(update,{id,treatment_done:[{description:'Changed',quantity:1,unit_price:250}],billing:{patient_id:'p1',consultation_fee:300,discount:0}});assert.equal(a.get().bills[0].total_amount,550);assert.equal(a.get().prescriptions[0].treatment_done[0].description,'Changed');
 const bill=a.get().bills[0]; const expected={items:structuredClone(bill.items),total:bill.total_amount,paid:bill.paid_amount,discount:bill.discount_amount||0};
 const edited=structuredClone(bill.items); edited[1].description='Updated procedure'; edited[1].unit_price=400;
 const reordered = { discount: expected.discount, paid: expected.paid, total: expected.total, items: expected.items.map(item => Object.fromEntries(Object.entries(item).reverse())) };
 await a.run(editBill,{billId:bill._id,reference:'U1',expected:reordered,items:edited,discount:0});
 assert.equal(a.get().bills[0].total_amount,700); assert.equal(a.get().prescriptions[0].treatment_done[0].description,'Updated procedure');
 await assert.rejects(a.run(editBill,{billId:bill._id,reference:'U1',expected,items:edited,discount:0}),/changed/);
 const visitBillCase=setup();
 visitBillCase.get().bills.push({_id:'opd_bill',prescription_id:'OPD_VISIT:visit1',patient_id:'p1',reference_number:'U1',bill_number:'GNH-INV-2026-001',items:[{id:1,description:'Consultation Fee',quantity:1,unit_price:300,total:300,item_type:'consultation'},{id:2,description:'OPD service',quantity:1,unit_price:100,total:100,item_type:'procedure'}],total_amount:400,paid_amount:200,balance_amount:200,payment_status:'PARTIAL',discount_amount:0});
 const visitRxId=await visitBillCase.run(create,rx);
 assert.equal(visitBillCase.get().bills.length,1);
 assert.equal(visitBillCase.get().bills[0].prescription_id,'OPD_VISIT:visit1');
 assert.equal(visitBillCase.get().bills[0].total_amount,600);
 assert.equal(visitBillCase.get().bills[0].paid_amount,200);
 await visitBillCase.run(update,{id:visitRxId,treatment_done:[{description:'Procedure',quantity:1,unit_price:250}],billing:{patient_id:'p1',consultation_fee:300,discount:0}});
 assert.equal(visitBillCase.get().bills.length,1);
 assert.equal(visitBillCase.get().bills[0].total_amount,650);
 assert.equal(visitBillCase.get().bills[0].items.length,3);
 const differentFeeCase=setup();
 differentFeeCase.get().bills.push({_id:'opd_bill',prescription_id:'OPD_VISIT:visit1',patient_id:'p1',reference_number:'U1',bill_number:'GNH-INV-2026-002',items:[{id:1,description:'Consultation Fee',quantity:1,unit_price:200,total:200,item_type:'consultation'}],total_amount:200,paid_amount:200,balance_amount:0,payment_status:'PAID',discount_amount:0});
 await differentFeeCase.run(create,{...rx,treatment_done:[],billing:{patient_id:'p1',consultation_fee:300,discount:0}});
 assert.equal(differentFeeCase.get().bills.length,1);
 assert.equal(differentFeeCase.get().bills[0].total_amount,200);
 assert.equal(differentFeeCase.get().bills[0].paid_amount,200);
 const current=a.get().bills[0]; current.paid_amount=600; const next={items:structuredClone(current.items),total:current.total_amount,paid:600,discount:0};
 await a.run(editBill,{billId:current._id,reference:'U1',expected:next,items:edited,discount:200});
 assert.equal(a.get().bills[0].total_amount,500); assert.equal(a.get().bills[0].paid_amount,600); assert.equal(a.get().bills[0].balance_amount,0); assert.equal(a.get().prescriptions[0].treatment_done[0].unit_price,400);
 const b=setup();b.get().bills.push({_id:'bill1',reference_number:'U1',prescription_id:'OPD_VISIT:visit1',total_amount:500,paid_amount:0,balance_amount:500});const entry={receipt_number:'R1',amount:100,payment_date:'2026-12-04',payment_method:'Cash'};const args={bill_id:'bill1',patient_id:'p1',transactions:[entry]};await b.run(recordBillTransactions,args);const original=b.get().payment_transactions[0]._id;await b.run(recordBillTransactions,args);assert.equal(b.get().payment_transactions.length,1);assert.equal(b.get().payment_transactions[0]._id,original);
 await assert.rejects(b.run(recordBillTransactions,{...args,transactions:[{...entry,amount:150}]}),/correction reason/);assert.equal(b.get().payment_transactions[0].amount,100);await b.run(recordBillTransactions,{...args,transactions:[{...entry,amount:150}],correction_reason:'Entry corrected'});assert.equal(b.get().payment_transactions[0]._id,original);assert.equal(b.get().payment_transaction_audit[0].before.amount,100);assert.equal(b.get().payment_transaction_audit[0].after.amount,150);assert.equal(b.get().bills[0].paid_amount,150);await assert.rejects(b.run(recordBillTransactions,{...args,transactions:[]}),/cannot be removed/);assert.equal(b.get().payment_transactions.length,1);
 console.log('Passed: bill edit synchronization, stale and paid safeguards; prescription/bill atomic rollback and update; receipt idempotence, correction audit and removal protection.');
})().catch(e=>{console.error(e);process.exitCode=1});
