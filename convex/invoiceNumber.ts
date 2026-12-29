export function nextInvoiceNumber(bills: { bill_number?: string }[], year = new Date().getFullYear()) {
  const pattern = new RegExp(`^(?:BNH|GNH|CH|KSD)-INV-${year}-(\\d+)$`, 'i');
  let highest = 0;
  for (const bill of bills) {
    const match = pattern.exec(bill.bill_number || '');
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `BNH-INV-${year}-${String(highest + 1).padStart(3, '0')}`;
}
