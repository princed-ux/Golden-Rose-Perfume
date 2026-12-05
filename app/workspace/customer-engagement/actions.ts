'use server';

import { revalidatePath } from 'next/cache';
import { requireStaff } from '@/src/lib/golden-rose/staff';
import { createClient } from '@/src/lib/supabase/server';

const commands = ['campaign.save', 'campaign.publish', 'campaign.schedule', 'campaign.cancel',
  'campaign.archive', 'article.save', 'article.publish', 'article.unpublish', 'article.archive'];
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const imageTypes: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export async function manageEngagement(form: FormData) {
  const staff = await requireStaff();
  const issue = (message: string) => ({ status: 'error' as const, message });
  if (staff.role !== 'owner') return issue('Only an active owner can manage customer engagement.');

  const field = (name: string) => String(form.get(name) ?? '').trim();
  const action = field('command');
  const id = field('id');
  if (!commands.includes(action) || !uuid.test(id)) return issue('Invalid content operation.');

  const localTime = field('publish_at');
  const publishAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localTime)
    ? localTime + ':00+01:00'
    : null;
  if ((localTime && !publishAt) || (action === 'campaign.schedule' && !publishAt)) {
    return issue('Choose a valid publication time in Lagos.');
  }
  if (action === 'campaign.schedule' && (!publishAt || Date.parse(publishAt) <= Date.now())) {
    return issue('Choose a future publication time.');
  }

  const client = await createClient();
  const input: Record<string, unknown> = { id, publish_at: publishAt, confirm: field('confirm') === 'on' };
  if (action.endsWith('.save')) {
    const title = field('title');
    const body = field('body');
    const article = action.startsWith('article');
    if (!title || title.length > (article ? 120 : 100) || !body || body.length > (article ? 12000 : 2000)) {
      return issue('Enter a title and message within the displayed limits.');
    }

    const target = field('link');
    const [destination, destinationId] = target.split(':');
    if (target && (!['product', 'category', 'article'].includes(destination) || !uuid.test(destinationId) ||
      (article && destination !== 'product'))) return issue('Choose a published destination.');
    const selected = field('selected').split(/[\s,]+/).filter(Boolean);
    if (selected.length > 100 || selected.some(value => !uuid.test(value))) {
      return issue('Enter up to 100 valid customer account IDs.');
    }
    if (!article && field('audience') === 'selected' && !selected.length) {
      return issue('Enter the customer account IDs for this audience.');
    }
    if (!article && field('audience') === 'public' && field('kind') !== 'general') {
      return issue('Guest announcements must use the General category.');
    }

    const image = form.get('upload');
    let path = field('existing_image');
    if (image instanceof File && image.size > 0) {
      const ext = imageTypes[image.type];
      if (!ext || image.size > 700000) return issue('Use a JPEG, PNG or WebP image under 700 KB.');
      path = crypto.randomUUID() + '.' + ext;
      const { error } = await client.storage.from('golden-rose-engagement').upload(path, image, { contentType: image.type });
      if (error) return issue('The image could not be saved. Check the file and try again.');
    }

    Object.assign(input, article
      ? { title, body, topic: field('topic'), cover: path, product_id: destinationId }
      : { title, body, kind: field('kind'), audience: field('audience'), selected, image: path,
        push: field('push') === 'on', destination, destination_id: destinationId });
  }

  const { data, error } = await client.rpc('gr_engagement_owner', { action, input });
  if (error || data?.ok !== true) {
    if (error?.code === '42501') return issue('This account does not have permission to change customer engagement.');
    if (error?.code === 'PGRST202') return issue('The engagement migration must be installed before saving.');
    return issue('The change could not be saved. Check the content state, audience and destination, then retry.');
  }
  revalidatePath('/workspace/customer-engagement');
  return { status: 'success' as const, message: action === 'campaign.publish'
    ? 'Published in the app. Check the delivery queue for push status.'
    : 'Engagement changes saved.' };
}
