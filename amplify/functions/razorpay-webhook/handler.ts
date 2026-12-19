// Razorpay webhook: Razorpay calls this URL when a payment is captured. The body's signature is checked
// with the webhook secret before anything is recorded, so a forged call cannot mark a booking as paid.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { byField, ddb, get, item, money, notify, now, table } from '../shared/db';
import { checkPayment, invoiceNumber } from '../shared/booking-rules';
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';

export const verifyWebhook = (body: string, signature: string, secret: string) => {
  const want = createHmac('sha256', secret).update(body).digest('hex');
  return !!signature && want.length === signature.length && timingSafeEqual(Buffer.from(want), Buffer.from(signature));
};

export const handler = async (event: any) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET ?? '';
  const body = event?.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString('utf8') : String(event?.body ?? '');
  const sig = event?.headers?.['x-razorpay-signature'] ?? event?.headers?.['X-Razorpay-Signature'] ?? '';
  if (!secret) return { statusCode: 503, body: 'Webhook secret not configured' };
  if (!verifyWebhook(body, sig, secret)) return { statusCode: 401, body: 'Bad signature' };
  const evt = JSON.parse(body);
  if (evt.event !== 'payment.captured') return { statusCode: 200, body: 'Ignored' };
  const pay = evt.payload?.payment?.entity;
  const pending = (await byField('Payment', 'gatewayOrderId', String(pay?.order_id ?? '')))[0];
  if (!pending || pending.status === 'CAPTURED') return { statusCode: 200, body: 'Nothing to do' };
  const b = await get('Booking', pending.bookingId);
  const amount = pay.amount / 100;
  if (!b || checkPayment(b, pending.kind, amount)) return { statusCode: 200, body: 'Not applicable' };
  const paid = (b.paid ?? 0) + amount;
  const confirm = b.status === 'APPROVED' && paid + 0.001 >= b.advanceDue;
  const t = now();
  const inv = item('Invoice', { bookingId: b.id, hallId: b.hallId, paymentId: pending.id, customerOwner: b.customerOwner, adminIds: b.adminIds ?? [],
    number: invoiceNumber(new Date(), pending.id.replace(/-/g, '')), amount, issuedAt: t,
    billTo: { name: b.customerName, email: b.customerEmail, phone: b.phone, couple: `${b.brideName} & ${b.groomName}` },
    lines: [{ label: `${b.hallName}: ${b.eventType ?? 'Wedding'} on ${b.date}`, amount: b.total }, { label: 'Paid before this receipt', amount: -(b.paid ?? 0) }, { label: `Paid online (Razorpay ${pay.method ?? ''}, ref ${pay.id})`, amount: -amount }, { label: 'Balance still due', amount: Math.max(0, b.total - paid) }] });
  const history = [...(Array.isArray(b.history) ? b.history : []), { at: t, payment: `${pending.kind} ${money(amount)}`, by: 'Razorpay', ...(confirm ? { status: 'CONFIRMED', note: 'Advance received' } : {}) }];
  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: [
      { Update: { TableName: table('Booking'), Key: { id: b.id }, ConditionExpression: 'paid = :old', UpdateExpression: 'SET paid = :p, history = :h, updatedAt = :t' + (confirm ? ', #s = :c' : ''),
        ExpressionAttributeNames: confirm ? { '#s': 'status' } : undefined, ExpressionAttributeValues: { ':old': b.paid ?? 0, ':p': paid, ':h': history, ':t': t, ...(confirm ? { ':c': 'CONFIRMED' } : {}) } } },
      { Update: { TableName: table('Payment'), Key: { id: pending.id }, ConditionExpression: '#st = :cr', UpdateExpression: 'SET #st = :cap, reference = :ref, #m = :m, invoiceId = :inv, updatedAt = :t',
        ExpressionAttributeNames: { '#st': 'status', '#m': 'method' }, ExpressionAttributeValues: { ':cr': 'CREATED', ':cap': 'CAPTURED', ':ref': pay.id, ':m': `Razorpay ${pay.method ?? ''}`.trim(), ':inv': inv.id, ':t': t } } },
      { Put: { TableName: table('Invoice'), Item: inv } },
    ] }));
  } catch (e: any) {
    if (e?.name === 'TransactionCanceledException') return { statusCode: 200, body: 'Already recorded' };
    throw e;
  }
  await notify({ owner: b.customerOwner, email: b.customerEmail, phone: b.phone, kind: 'PAYMENT', bookingId: b.id, title: `Payment received: ${money(amount)}`, body: `We received ${money(amount)} online for ${b.hallName} on ${b.date}. Invoice ${inv.number}.${confirm ? ' Your booking is now confirmed.' : ''}` });
  return { statusCode: 200, body: 'Recorded' };
};
