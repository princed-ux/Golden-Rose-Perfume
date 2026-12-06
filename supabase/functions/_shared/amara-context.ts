import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

type Message = { role: 'customer' | 'amara'; text: string };
type Context = {
  messages: Message[];
  state: Record<string, unknown> & { style?: unknown };
  preferredStyle: string | null;
};

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

export async function ownedAmaraContext(
  url: string, key: string, authorization: string, body: Record<string, unknown>, question: string,
): Promise<Context | null> {
  if (body.conversationId === undefined && body.revision === undefined) return null;
  if (typeof body.conversationId !== 'string' || !uuid.test(body.conversationId) ||
      typeof body.revision !== 'number' || !Number.isInteger(body.revision) ||
      body.revision < 1 || body.revision > 2147483647) throw new Error('Invalid conversation reference');

  const caller = createClient(url, key, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await caller.rpc('gr_amara_conversation_context', {
    p_conversation_id: body.conversationId, p_revision: body.revision,
  }).abortSignal(AbortSignal.timeout(3500));
  if (error || !isRecord(data) || !Array.isArray(data.messages)) throw new Error('Conversation unavailable');
  const messages = data.messages.slice(-10).flatMap((item: unknown): Message[] =>
    isRecord(item) && (item.role === 'customer' || item.role === 'amara') &&
    typeof item.text === 'string' && item.text.trim()
      ? [{ role: item.role, text: item.text.slice(0, 600) }]
      : [],
  );
  const latest = messages.pop();
  if (latest?.role !== 'customer' || latest.text.trim() !== question) throw new Error('Conversation changed');
  return {
    messages,
    state: isRecord(data.state) ? data.state : {},
    preferredStyle: typeof data.preferredStyle === 'string' ? data.preferredStyle.slice(0, 80) : null,
  };
}
