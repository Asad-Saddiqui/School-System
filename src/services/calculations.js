/**
 * Centralized financial calculation service.
 * All screens must use these helpers — never duplicate fee math in the UI.
 */

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function computeDiscount(grossFee, discountType, discountValue) {
  const gross = roundMoney(grossFee);
  const value = Number(discountValue) || 0;
  let discount = 0;
  if (discountType === 'Percentage') {
    discount = roundMoney((gross * value) / 100);
  } else {
    discount = roundMoney(value);
  }
  if (discount > gross) discount = gross;
  return discount;
}

function computeNetFee(grossFee, discountAmount) {
  return roundMoney(Math.max(0, roundMoney(grossFee) - roundMoney(discountAmount)));
}

function computeTotalPayable({
  currentFee = 0,
  discount = 0,
  previousBalance = 0,
  lateFee = 0,
  otherCharges = 0
}) {
  // currentFee is typically already net of assignment discount;
  // discount field on voucher stores the applied discount amount for reporting.
  const netCurrent = roundMoney(currentFee);
  return roundMoney(
    netCurrent + roundMoney(previousBalance) + roundMoney(lateFee) + roundMoney(otherCharges)
  );
}

function computeOutstanding(totalPayable, paidAmount) {
  return roundMoney(Math.max(0, roundMoney(totalPayable) - roundMoney(paidAmount)));
}

function determineVoucherStatus({ totalPayable, paidAmount, dueDate, status }) {
  if (status === 'Cancelled') return 'Cancelled';
  const paid = roundMoney(paidAmount);
  const total = roundMoney(totalPayable);
  const remaining = computeOutstanding(total, paid);

  if (remaining <= 0 && paid > 0) return 'Paid';
  if (paid <= 0) {
    if (dueDate && isPastDue(dueDate)) return 'Overdue';
    return 'Unpaid';
  }
  if (remaining > 0) {
    if (dueDate && isPastDue(dueDate)) return 'Overdue';
    return 'Partially Paid';
  }
  return 'Paid';
}

function isPastDue(dueDate) {
  if (!dueDate) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dueDate + 'T00:00:00');
  return due < today;
}

function sumComponents(components, monthlyOnly = false) {
  if (!Array.isArray(components)) return 0;
  return roundMoney(
    components
      .filter((c) => c.status !== 'Inactive')
      .filter((c) => !monthlyOnly || c.frequency === 'Monthly')
      .reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
  );
}

/** Monthly voucher fee from structure: Monthly components only (recurring). */
function monthlyFeeFromComponents(components) {
  return sumComponents(components, true);
}

module.exports = {
  roundMoney,
  computeDiscount,
  computeNetFee,
  computeTotalPayable,
  computeOutstanding,
  determineVoucherStatus,
  isPastDue,
  sumComponents,
  monthlyFeeFromComponents
};
