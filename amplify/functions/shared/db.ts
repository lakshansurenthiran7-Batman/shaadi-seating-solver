// Small DynamoDB + notification helpers shared by the hall-management Lambdas.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand, UpdateCommand, type ScanCommandInput } from '@aws-sdk/lib-dynamodb';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { randomUUID } from 'node:crypto';

export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const ses = new SESv2Client({});

export type Model = 'Hall' | 'Booking' | 'Wedding' | 'Guest' | 'GuestGroup' | 'SeatingPlan' | 'Payment' | 'Invoice' | 'Notification' | 'AuditLog' | 'SlotLock';
export const table = (m: Model) => {
  const t = process.env[`TABLE_${m}`];
  if (!t) throw new Error(`Table for ${m} is not configured`);
  return t;
};

export const now = () => new Date().toISOString();
export const newId = () => randomUUID();

/** A new item in an Amplify model table, with the fields AppSync expects. */
export const item = (m: Model, fields: Record<string, unknown>): Record<string, any> & { id: string } => {
  const t = now();
  return { id: newId(), ...fields, __typename: m, createdAt: t, updatedAt: t };
};

export async function get<T = any>(m: Model, id: string): Promise<T | null> {
  const r = await ddb.send(new GetCommand({ TableName: table(m), Key: { id } }));
  return (r.Item as T) ?? null;
}

export async function put(m: Model, it: Record<string, unknown>) {
  await ddb.send(new PutCommand({ TableName: table(m), Item: it }));
  return it;
}

export async function scanAll<T = any>(m: Model, extra: Partial<ScanCommandInput> = {}): Promise<T[]> {
  const out: T[] = [];
  let ExclusiveStartKey: Record<string, any> | undefined;
  do {
    const r = await ddb.send(new ScanCommand({ TableName: table(m), ExclusiveStartKey, ...extra }));
    out.push(...((r.Items as T[]) ?? []));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return out;
}

export const byField = <T = any>(m: Model, field: string, value: string) =>
  scanAll<T>(m, { FilterExpression: '#f = :v', ExpressionAttributeNames: { '#f': field }, ExpressionAttributeValues: { ':v': value } });

export async function setFields(m: Model, id: string, fields: Record<string, unknown>) {
  const f: Record<string, unknown> = { ...fields, updatedAt: now() };
  const keys = Object.keys(f);
  await ddb.send(new UpdateCommand({
    TableName: table(m), Key: { id },
    UpdateExpression: 'SET ' + keys.map((k, i) => `#k${i} = :v${i}`).join(', '),
    ExpressionAttributeNames: Object.fromEntries(keys.map((k, i) => [`#k${i}`, k])),
    ExpressionAttributeValues: Object.fromEntries(keys.map((k, i) => [`:v${i}`, f[k]])),
  }));
}

export const money = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Email through Amazon SES. Returns false (and never throws) when SES refuses, so the operation itself still succeeds. */
export async function sendEmail(to: string | string[] | undefined, subject: string, text: string) {
  const list = (Array.isArray(to) ? to : [to]).filter((x): x is string => !!x && x.includes('@'));
  const from = process.env.FROM_EMAIL;
  if (!list.length || !from) return false;
  const html = `<div style="font-family:Georgia,serif;background:#f6f0e6;padding:24px;color:#241b14"><h2 style="margin:0 0 12px;color:#a97c2f">SHAADI</h2><p style="font:15px/1.6 Arial,sans-serif;white-space:pre-line">${esc(text)}</p></div>`;
  try {
    await ses.send(new SendEmailCommand({
      FromEmailAddress: `SHAADI <${from}>`,
      Destination: { ToAddresses: list },
      Content: { Simple: { Subject: { Data: subject }, Body: { Text: { Data: text }, Html: { Data: html } } } },
    }));
    return true;
  } catch (e) {
    console.warn('SES email not sent:', (e as Error).message);
    return false;
  }
}

/** WhatsApp Cloud API: switched on only when WHATSAPP_TOKEN and WHATSAPP_PHONE_ID are set. */
export async function sendWhatsApp(phone: string | undefined, text: string) {
  const token = process.env.WHATSAPP_TOKEN, phoneId = process.env.WHATSAPP_PHONE_ID;
  const to = String(phone ?? '').replace(/\D/g, '');
  if (!token || !phoneId || to.length < 10) return false;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: to.length === 10 ? '91' + to : to, type: 'text', text: { body: text } }),
    });
    return r.ok;
  } catch { return false; }
}

/** In-app notification + email (+ WhatsApp when configured). */
export async function notify(opts: { owner?: string; email?: string | string[]; phone?: string; title: string; body: string; kind: string; bookingId?: string }) {
  if (opts.owner) await put('Notification', item('Notification', { userOwner: opts.owner, title: opts.title, body: opts.body, kind: opts.kind, bookingId: opts.bookingId, read: false }));
  const emailed = await sendEmail(opts.email, opts.title, opts.body);
  await sendWhatsApp(opts.phone, `${opts.title}\n${opts.body}`);
  return emailed;
}

export async function audit(actor: { owner: string; email?: string }, action: string, target: string, details: unknown, hall?: { id: string; adminIds?: string[] } | null) {
  await put('AuditLog', item('AuditLog', { actor: actor.owner, actorEmail: actor.email, action, target, details, hallId: hall?.id, adminIds: hall?.adminIds ?? [] }));
}
