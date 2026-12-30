const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'svaasth-integrity-'));
const compiled = spawnSync(path.join(root, 'node_modules/.bin/tsc'), ['convex/payment_transactions.ts', 'convex/opd_queue.ts', 'convex/prescriptions.ts', 'convex/patient_management.ts', 'convex/bills.ts', 'convex/daily_case_register.ts', '--outDir', output, '--module', 'commonjs', '--target', 'es2022', '--moduleResolution', 'node', '--skipLibCheck', '--allowJs', '--esModuleInterop'], { cwd: root, encoding: 'utf8' });
if (compiled.status !== 0) throw new Error(compiled.stdout + compiled.stderr);
fs.mkdirSync(path.join(output, '_generated'), { recursive: true });
fs.writeFileSync(path.join(output, '_generated/server.js'), `const c = require('convex/server'); exports.query = c.queryGeneric; exports.mutation = c.mutationGeneric; exports.internalQuery = c.internalQueryGeneric; exports.internalMutation = c.internalMutationGeneric;`);
fs.writeFileSync(path.join(output, '_generated/api.js'), "exports.internal = require('convex/server').anyApi;");
fs.symlinkSync(path.join(root, 'node_modules'), path.join(output, 'node_modules'), 'dir');
const { recordBillTransactions, recordRefund, todayCollections } = require(path.join(output, 'payment_transactions.js'));
const { collect, editBill, queuePayments, receipt, reverseVisitPayment, saveBill } = require(path.join(output, 'patient_management.js'));
const { getById: getBillById, list: listBills } = require(path.join(output, 'bills.js'));
const { list: listDailyCases } = require(path.join(output, 'daily_case_register.js'));
const { create, update } = require(path.join(output, 'prescriptions.js'));
const { checkInAppointment, dayCounts, setStarred } = require(path.join(output, 'opd_queue.js'));
process.on('exit', () => fs.rmSync(output, { recursive: true, force: true }));
function setup() {
 let state={patients:[{_id:'p1',reference_number:'U1'}],opd_queue:[{_id:'q1',queue_id:'visit1',uhid:'U1',status:'Waiting'}], bills:[],prescriptions:[],payment_transactions:[],payment_transaction_audit:[],crown_cutting_register:[],appointments:[],daily_case_manual:[],daily_case_overrides:[]}; let seq=0;
 const db={normalizeId:(table,id)=>id, get:async id=>Object.values(state).flat().find(x=>x._id===id)||null,
 query:table=>{let cond=[]; const chain={order:()=>chain,withIndex:(_name,fn)=>{const q={eq:(field,val)=>{cond.push([field,'eq',val]); return q;},gte:(field,val)=>{cond.push([field,'gte',val]); return q;},lt:(field,val)=>{cond.push([field,'lt',val]); return q;},lte:(field,val)=>{cond.push([field,'lte',val]); return q;}};fn(q);return chain;},take:async n=>[...(state[table]||[])].filter(x=>cond.every(([k,op,v])=>op==='eq'?x[k]===v:op==='gte'?x[k]>=v:op==='lt'?x[k]<v:x[k]<=v)).slice(0,n),collect:async()=>[...(state[table]||[])].filter(x=>cond.every(([k,op,v])=>op==='eq'?x[k]===v:op==='gte'?x[k]>=v:op==='lt'?x[k]<v:x[k]<=v)),first:async()=>((state[table]||[]).find(x=>cond.every(([k,op,v])=>op==='eq'?x[k]===v:op==='gte'?x[k]>=v:op==='lt'?x[k]<v:x[k]<=v))||null),unique:async()=>((state[table]||[]).find(x=>cond.every(([k,op,v])=>op==='eq'?x[k]===v:op==='gte'?x[k]>=v:op==='lt'?x[k]<v:x[k]<=v))||null)};return chain;},
 insert:async(table,data)=>{const id=`${table}_${++seq}`;(state[table] ||= []).push({_id:id,_creationTime:seq,...data});return id;}, patch:async(id,data)=>{const row=Object.values(state).flat().find(x=>x._id===id);if(!row)throw Error('missing');Object.assign(row,data);},delete:async()=>{throw Error('should not delete');}};
 async function run(fn,args){const snapshot=structuredClone(state);try{return await fn._handler({db},args)}catch(e){state=snapshot;throw e;}} return {db,run,get:()=>state};
}
(async()=>{
 const splitCase = setup();
 const splitBill = {
   reference: 'U1', patientId: 'p1', visitId: 'visit1', doctor: 'Sample Doctor',
   items: [{ description: 'Consultation', quantity: 1, unit_price: 300, discount: 0, item_type: 'consultation' }],
   amount: 300, mode: 'Cash + UPI', splitPayment: { cash: 150, upi: 150 },
 };
 await assert.rejects(splitCase.run(saveBill, { ...splitBill, splitPayment: { cash: 150, upi: 149 } }), /add up/);
 assert.equal(splitCase.get().bills.length, 0);
 assert.equal(splitCase.get().payment_transactions.length, 0);
 const splitResult = await splitCase.run(saveBill, splitBill);
 const splitPayments = splitCase.get().payment_transactions;
 assert.deepEqual(splitPayments.map(payment => [payment.payment_method, payment.amount]), [['Cash', 150], ['UPI', 150]]);
 assert(splitPayments.every(payment => payment.bill_id === splitResult.id));
 assert.equal(new Set(splitPayments.map(payment => payment.receipt_number)).size, 2);
 assert.equal(splitCase.get().bills[0].paid_amount, 300);
 assert.equal(splitCase.get().opd_queue[0].paymentStatus, 'PAID');
 await assert.rejects(splitCase.run(saveBill, splitBill), /already billed/);
 assert.equal(splitCase.get().payment_transactions.length, 2);
 const visitLookup = { visits: [{ id: 'visit1', reference: 'U1' }] };
 assert.deepEqual(await splitCase.run(queuePayments, { ...visitLookup, includePaymentDetails: false }), [{ id: 'visit1', paid: 300, due: 0 }]);
 const [summary] = await splitCase.run(queuePayments, visitLookup);
 assert.deepEqual(summary.paymentDetails, {
   received: 300, isExempt: false, methods: [{ mode: 'Cash', amount: 150 }, { mode: 'UPI', amount: 150 }],
 });
 const [wrongPatient] = await splitCase.run(queuePayments, {
   visits: [{ id: 'visit1', reference: 'U2' }], includePaymentDetails: true,
 });
 assert.equal(wrongPatient.paymentDetails, undefined);
 const exemptCase = setup();
 exemptCase.get().opd_queue[0].paymentMode = 'Free / Exempt';
 const [exempt] = await exemptCase.run(queuePayments, { ...visitLookup, includePaymentDetails: true });
 assert.deepEqual(exempt.paymentDetails, { received: 0, isExempt: true, methods: [] });
 assert.equal(summary.isStarred, false);
 await assert.rejects(splitCase.run(setStarred, { queueId: 'visit1', reference: 'U2', isStarred: true }), /not found/);
 await splitCase.run(setStarred, { queueId: 'visit1', reference: 'U1', isStarred: true });
 const [starred] = await splitCase.run(queuePayments, { ...visitLookup, includePaymentDetails: true });
 assert.equal(starred.isStarred, true);
 assert.deepEqual(starred.paymentDetails, summary.paymentDetails);
 assert.equal(splitCase.get().opd_queue[0].status, 'Waiting');
 await splitCase.run(setStarred, { queueId: 'visit1', reference: 'U1', isStarred: false });
 assert.equal(splitCase.get().opd_queue[0].isStarred, false);
 const vipCase = setup();
 vipCase.get().appointments.push({ _id: 'a1', status: 'CONFIRMED', visitCategory: 'VIP' });
 const appointmentItem = {
   id: 'new-visit', uhid: 'U1', doctor: 'Sample Doctor', patientId: 'p1', registeredAt: new Date().toISOString(),
 };
 const vipCheckIn = { appointmentId: 'a1', item: appointmentItem };
 await assert.rejects(vipCase.run(checkInAppointment, vipCheckIn), /Choose a payment method/);
 await assert.rejects(vipCase.run(checkInAppointment, { ...vipCheckIn, paymentMethod: 'Cash + UPI', splitPayment: { cash: 100, upi: 300 } }), /add up/);
 assert.equal(vipCase.get().opd_queue.length, 1);
 assert.equal(vipCase.get().bills.length, 0);
 await vipCase.run(checkInAppointment, { ...vipCheckIn, paymentMethod: 'Cash + UPI', splitPayment: { cash: 200, upi: 300 } });
 assert.equal(vipCase.get().bills[0].paid_amount, 500);
 assert.equal(vipCase.get().opd_queue[1].visitCategory, 'VIP');
 assert.deepEqual(vipCase.get().payment_transactions.map(row => [row.payment_method, row.amount]), [['Cash', 200], ['UPI', 300]]);
 assert.equal((await vipCase.run(checkInAppointment, vipCheckIn)).already, true);
 assert.equal(vipCase.get().bills.length, 1);
 const onlineCase = setup();
 onlineCase.get().appointments.push({ _id: 'a1', status: 'CONFIRMED', visitCategory: 'Online Consultation' });
 await assert.rejects(onlineCase.run(checkInAppointment, { ...vipCheckIn, paymentMethod: 'Cash' }), /must be paid by UPI/);
 assert.equal(onlineCase.get().opd_queue.length, 1);
 await onlineCase.run(checkInAppointment, vipCheckIn);
 assert.equal(onlineCase.get().bills[0].paid_amount, 500);
 assert.equal(onlineCase.get().opd_queue[1].visitCategory, 'Online Consultation');
 assert.deepEqual(onlineCase.get().payment_transactions.map(row => [row.payment_method, row.amount]), [['UPI', 500]]);
 assert.equal((await onlineCase.run(checkInAppointment, vipCheckIn)).already, true);
 assert.equal(onlineCase.get().payment_transactions.length, 1);
 const onlineWalkIn = setup();
 onlineWalkIn.get().opd_queue[0].visitCategory = 'Online Consultation';
 const onlineBill = {
   ...splitBill, amount: 500, mode: 'UPI', splitPayment: undefined,
   items: [{ ...splitBill.items[0], unit_price: 500 }],
 };
 await assert.rejects(onlineWalkIn.run(saveBill, { ...onlineBill, mode: 'Cash' }), /in full by UPI/);
 await assert.rejects(onlineWalkIn.run(saveBill, { ...onlineBill, amount: 400 }), /in full by UPI/);
 await onlineWalkIn.run(saveBill, onlineBill);
 assert.equal(onlineWalkIn.get().opd_queue[0].paymentMode, 'UPI');
 console.log('Passed: online consultation is ₹500, UPI-only, and billed once.');
 for (const category of ['VIP Free', 'Hazardous', 'General']) {
   const checkInCase = setup();
   checkInCase.get().appointments.push({ _id: 'a1', status: 'CONFIRMED' });
   await checkInCase.run(checkInAppointment, { ...vipCheckIn, visitCategory: category });
   assert.equal(checkInCase.get().opd_queue[1].visitCategory, category);
   assert.equal(checkInCase.get().appointments[0].visitCategory, category);
   assert.equal(checkInCase.get().bills.length, 0);
   assert.equal(checkInCase.get().opd_queue[1].paymentMode, category === 'VIP Free' ? 'Free / Exempt' : undefined);
   const [details] = await checkInCase.run(queuePayments, { visits: [{ id: 'new-visit', reference: 'U1' }], includePaymentDetails: true });
   assert.equal(details.visitCategory, category);
 }
 console.log('Passed: appointment categories, VIP ₹500 split payment, exempt visits, and duplicate check-in protection.');
 console.log('Passed: visit stars are scoped to the patient and preserve status and payments.');
 console.log('Passed: Cash + UPI split totals, distinct receipts, queue status and duplicate protection.');
 const refundCase = setup();
 const refundBill = await refundCase.run(saveBill, splitBill);
 const originalPayment = structuredClone(refundCase.get().payment_transactions[0]);
 refundCase.get().clinic_sessions = [{ _id: 'session', tokenHash: require('node:crypto').createHash('sha256').update('test-token').digest('hex'), email: 'tester', expiresAt: Date.now()+60000 }];
 const correctionCase = setup();
 await correctionCase.run(saveBill, splitBill);
 correctionCase.get().clinic_sessions = structuredClone(refundCase.get().clinic_sessions);
 const correction = { token: 'test-token', visitId: 'visit1', reference: 'U1', expectedPaid: 300, reason: 'Payment entered in error' };
 await assert.rejects(correctionCase.run(reverseVisitPayment, {...correction, token: 'invalid'}), /Sign in/);
 await assert.rejects(correctionCase.run(reverseVisitPayment, {...correction, expectedPaid: 200}), /changed/);
 await correctionCase.run(reverseVisitPayment, correction);
 assert.equal(correctionCase.get().bills[0].balance_amount, 300);
 assert.equal(correctionCase.get().bills[0].paid_amount, 0);
 assert.equal(correctionCase.get().opd_queue[0].paymentStatus, 'PENDING');
 assert.deepEqual(correctionCase.get().payment_transaction_audit.map(x => [x.before.amount, x.after.amount]), [[150, 0], [150, 0]]);
 await assert.rejects(correctionCase.run(reverseVisitPayment, correction), /changed/);
 console.log('Passed: a confirmed correction reverses split receipts, reopens dues and preserves the audit trail.');
 const refund = { token: 'test-token', receiptId: originalPayment._id, method: 'Card', amount: 45.5, reason: 'Returned to patient', expectedRefunded: 0, requestId: 'first' };
 await assert.rejects(refundCase.run(recordRefund, {...refund, token: 'invalid'}), /Sign in/);
 const refundId = await refundCase.run(recordRefund, refund);
 assert.equal(await refundCase.run(recordRefund, refund), refundId);
 assert.deepEqual(refundCase.get().payment_transactions[0], originalPayment);
 const posted = refundCase.get().payment_transactions.find(row => row._id === refundId);
 assert.deepEqual([posted.refund_of, posted.amount, posted.payment_method], [originalPayment._id, -45.5, 'Card']);
 assert.equal(refundCase.get().bills[0].paid_amount, 254.5);
 assert.equal(refundCase.get().bills[0].balance_amount, 45.5);
 assert.equal(refundCase.get().bills[0].payment_status, 'PARTIAL');
 assert.equal((await refundCase.run(queuePayments, visitLookup))[0].paymentDetails.received, 254.5);
 await assert.rejects(refundCase.run(recordRefund, {...refund, requestId: 'stale'}), /Another refund/);
 await assert.rejects(refundCase.run(recordRefund, {...refund, requestId: 'over', amount: 104.51, expectedRefunded: 45.5}), /exceeds/);
 await assert.rejects(refundCase.run(recordRefund, {...refund, requestId: 'zero', amount: 0}), /positive/);
 await assert.rejects(refundCase.run(recordRefund, {...refund, receiptId: refundId}), /original/);
 await refundCase.run(recordRefund, {...refund, amount: 104.5, expectedRefunded: 45.5, requestId: 'remainder'});
 await refundCase.run(recordRefund, {...refund, receiptId: refundCase.get().payment_transactions[1]._id, amount: 150, requestId: 'second'});
 assert.equal(refundCase.get().bills[0].refunded_amount, 300);
 assert.equal(refundCase.get().bills[0].paid_amount, 0);
 assert.equal(refundCase.get().bills[0].payment_status, 'PENDING');
 const originalEntries = refundCase.get().payment_transactions.filter(t => !t.refund_of).map(({amount, payment_method, payment_date, receipt_number, notes}) => ({amount, payment_method, payment_date, receipt_number, notes}));
 await refundCase.run(recordBillTransactions, {bill_id: refundBill.id, patient_id: 'p1', transactions: originalEntries});
 assert.equal(refundCase.get().bills[0].paid_amount, 0);
 assert.equal(refundCase.get().payment_transactions.length, 5);
 console.log('Passed: full and partial refunds, independent methods, receipt preservation, retry and stale request protection, net balances and receipt sync.');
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
 const reverseCase = setup();
 reverseCase.get().clinic_sessions = [{ _id: 'session', tokenHash: require('node:crypto').createHash('sha256').update('test-token').digest('hex'), email: 'staff@bhalmeclinic.com', expiresAt: Date.now()+60000 }];
 const reverseBillResult = await reverseCase.run(saveBill, splitBill);
 const reverseArgs = { token: 'test-token', visitId: 'visit1', reference: 'U1', expectedPaid: 300 };
 await assert.rejects(reverseCase.run(reverseVisitPayment, { ...reverseArgs, reason: '   ' }), /reason/);
 await assert.rejects(reverseCase.run(reverseVisitPayment, { ...reverseArgs, reference: 'U2', reason: 'Wrong patient' }), /do not match/);
 await assert.rejects(reverseCase.run(reverseVisitPayment, { ...reverseArgs, expectedPaid: 200, reason: 'Stale amount' }), /changed/);
 await reverseCase.run(reverseVisitPayment, { ...reverseArgs, reason: 'Marked paid in error' });
 assert.equal(reverseCase.get().bills[0].paid_amount, 0);
 assert.equal(reverseCase.get().bills[0].balance_amount, 300);
 assert.equal(reverseCase.get().bills[0].payment_status, 'PENDING');
 assert.equal(reverseCase.get().opd_queue[0].paymentStatus, 'PENDING');
 assert.equal(reverseCase.get().opd_queue[0].paymentMode, undefined);
 assert.deepEqual(reverseCase.get().payment_transactions.map(payment => payment.amount), [0, 0]);
 assert.equal(reverseCase.get().payment_transaction_audit.length, 2);
 assert(reverseCase.get().payment_transaction_audit.every(audit => audit.action === 'CORRECTED' && audit.after.amount === 0 && audit.reason.includes('Marked paid in error')));
 const [reversedSummary] = await reverseCase.run(queuePayments, { visits: [{ id: 'visit1', reference: 'U1' }], includePaymentDetails: true });
 assert.equal(reversedSummary.paid, 0);
 assert.equal(reversedSummary.due, 300);
 assert.deepEqual(reversedSummary.paymentDetails, { received: 0, isExempt: false, methods: [] });
 await reverseCase.run(collect, { billId: reverseBillResult.id, amount: 300, mode: 'UPI' });
 assert.equal(reverseCase.get().bills[0].paid_amount, 300);
 assert.equal(reverseCase.get().bills[0].payment_status, 'PAID');
 assert.equal(reverseCase.get().payment_transactions.length, 3);
 assert.equal(new Set(reverseCase.get().payment_transactions.map(payment => payment.receipt_number)).size, 3);
 await reverseCase.run(reverseVisitPayment, { ...reverseArgs, reason: 'Second correction' });
 assert.equal(reverseCase.get().payment_transaction_audit.length, 3);
 const billDetail = await reverseCase.run(getBillById, { id: reverseBillResult.id });
 assert(billDetail.correction_reasons.some(r => r.includes('Marked paid in error')));
 assert(billDetail.correction_reasons.some(r => r.includes('Second correction')));
 const listedBills = await reverseCase.run(listBills, {});
 assert(listedBills[0].correction_reasons.some(r => r.includes('Marked paid in error')));
 const receiptDetail = await reverseCase.run(receipt, { id: reverseCase.get().payment_transactions[0]._id });
 assert.equal(receiptDetail.audits.length, 1);
 assert(receiptDetail.audits[0].reason.includes('Marked paid in error'));
 const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
 const collections = await reverseCase.run(todayCollections, { day: today });
 const reversedEntries = collections.filter(entry => entry.isReversed);
 assert.equal(reversedEntries.length, 3);
 assert(reversedEntries.every(entry => entry.amount === 0 && entry.originalAmount > 0 && entry.reversalReason));
 reverseCase.get().opd_queue[0].status = 'Completed';
 reverseCase.get().opd_queue[0].registeredAt = new Date().toISOString();
 reverseCase.get().opd_queue[0].name = 'Test Patient';
 const registerRows = await reverseCase.run(listDailyCases, { startDate: today, endDate: today });
 assert.equal(registerRows.length, 1);
 assert(registerRows[0].correctionReasons.some(r => r.includes('Marked paid in error')));
 const countsCase = setup();
 countsCase.get().opd_queue = [
   { _id: 'q1', queue_id: 'visit1', uhid: 'U1', name: 'Patient One', phone: '9876543210', status: 'Arrived', registeredAt: new Date().toISOString() },
   { _id: 'q2', queue_id: 'visit2', uhid: 'U2', name: 'Patient Two', phone: '9876543211', status: 'Arrived', registeredAt: new Date().toISOString() },
   { _id: 'q3', queue_id: 'visit3', uhid: 'U3', name: 'Patient Three', phone: '9876543212', status: 'Completed', registeredAt: new Date().toISOString() },
   { _id: 'q4', queue_id: 'visit4', uhid: 'U4', name: 'Patient Four', phone: '9876543213', status: 'Cancelled', registeredAt: new Date().toISOString() },
   { _id: 'q5', queue_id: 'appointment_a1', uhid: 'U5', name: 'Placeholder', phone: '9876543214', status: 'Booked', registeredAt: new Date().toISOString() },
 ];
 countsCase.get().prescriptions = [{ _id: 'rx2', opd_visit_id: 'visit2', reference_number: 'U2', prescription_date: today }];
 assert.deepEqual(await countsCase.run(dayCounts, { day: today }), { waiting: 1, completed: 2 });
 console.log('Passed: reversing a paid visit creates audited receipt corrections, surfaces reasons in bills/collections/register reports, and reopens the bill as outstanding.');
 console.log('Passed: bill edit synchronization, stale and paid safeguards; prescription/bill atomic rollback and update; receipt idempotence, correction audit and removal protection.');
})().catch(e=>{console.error(e);process.exitCode=1});
