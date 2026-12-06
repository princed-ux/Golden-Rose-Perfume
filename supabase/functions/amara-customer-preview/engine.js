export function grounded(question, prior, catalogue = null) {
  const styles = {
    woody: /\b(woody|woodsy|oud|cedar(?:wood)?|sandalwood|vetiver)\b/i,
    floral: /\b(floral|flowers?|rose|jasmine|peony)\b/i,
    fresh: /\b(fresh|citrus|lemon|bergamot|marine|aquatic)\b/i,
    sweet: /\b(sweet|gourmand|vanilla|caramel|chocolate)\b/i,
    fruity: /\b(fruity|peach|pear|mango|berries)\b/i,
    musk: /\b(musk|musky|clean|linen|powdery)\b/i,
    amber: /\b(amber|spicy|resin|cardamom|incense)\b/i
  };
  const website = 'https://golden-rose-perfume.vercel.app';
  const state = {
    style: typeof prior?.style === 'string' && Object.hasOwn(styles, prior.style) ? prior.style : null,
    budgetMinor: Number.isSafeInteger(prior?.budgetMinor) && prior.budgetMinor >= 0 ? prior.budgetMinor : null,
    pending: prior?.pending === true,
    exclusion: prior?.exclusion === true
  };
  const q = question.trim().toLowerCase();
  const reply = (answer, route, recommendations = [], sources = []) => ({ok:true,answer,route,recommendations,sources,state:{...state},mode:'grounded-pilot'});
  if (/^(start over|new conversation|reset conversation)[.! ]*$/.test(q)) {
    Object.assign(state,{style:null,budgetMinor:null,pending:false,exclusion:false});
    return reply('Let’s find your next fragrance. Which scent style do you enjoy?', 'reset');
  }
  if (/\b(credentials?|database|payroll|private records|another customer|all customers|employee salaries|passwords)\b/.test(q)) return reply('I cannot disclose private records or credentials.','privacy');
  const knowledge = [
    [/\b(founder|founded|owner|ceo|proprietor|who (started|owns)|founding|established|company history|when (did|was).*golden rose|signature scent)\b/, 'I do not have an approved founder biography or verified founding date. Please contact Golden Rose for confirmation.', '/contact'],
    [/\b(location|located|directions?|trade fair|where (una|you) dey|where is (your shop|golden rose)|physical store|shop address|store address|visit)\b/, 'Public listings place Golden Rose Perfume in Trade Fair Market, Amuwo Odofin, Lagos. Please confirm the exact shop address and directions with the store before travelling.', '/contact'],
    [/\b(opening hours|closing hours|are you open|open today|what time.*(open|close))\b/, 'Current opening hours have not been verified. Contact the store before visiting.', '/contact'],
    [/\b(who are you|your name|who is amara)\b/, 'I am Amara, Golden Rose Perfume’s shopping assistant. I can help with fragrance discovery, education and store guidance.', '/about'],
    [/\b(what is golden rose|golden rose all about|tell me about golden rose|about your (store|company|business))\b/, 'Golden Rose Perfume is a fragrance boutique for discovering and shopping for fragrances. Explore the collection online or contact the team for help choosing a scent.', '/about'],
    [/\b(track(ing)?|where is my order|parcel|order status|order never reach|dispatched|receipt|i (paid|don pay))\b/, 'Sign in and open My order requests from Account to review the recorded status, verified payment information and available receipt references. I cannot independently confirm a transaction here.', '/contact'],
    [/\b(wholesale|bulk purchase|reseller)\b/, 'Contact Golden Rose to confirm wholesale quantities, current prices and ordering arrangements.', '/contact'],
    [/\b(refund|cancel|exchange|return policy)\b/, 'Contact the store with your order reference to confirm the cancellation, return or refund arrangements applicable to your order.', '/contact'],
    [/\b(how (do|can) i (order|buy)|place an order|how to order|checkout)\b/, 'Choose a fragrance in Shop, select a variant, add it to Bag, review your contact and delivery details, and send the prepared WhatsApp enquiry. The store confirms final arrangements.', '/faq'],
    [/\b(notification(s)?|promotional messages)\b/, 'Open Account and choose Notifications and preferences to manage your customer communication settings.', '/faq'],
    [/\b(wishlist|saved fragrances|favou?rites)\b/, 'Open Wishlist in the customer app to view saved fragrances.', '/shop'],
    [/\b(contact|whatsapp number|phone number|customer support|opening times)\b/, 'Use the official Contact page or customer support in Account for the current store contact options.', '/contact'],
    [/\b(allerg(y|ies|ic)|irritation|sensitive skin)\b/, 'Fragrance ingredients can cause irritation or allergic reactions. Check the manufacturer’s ingredient information and seek professional advice if you have a known sensitivity.', null],
    [/\b(always|exactly|guarantee|every)\b.*\b(last|hours|longevity)\b|\b(longevity|lasts?|lasting)\b.*\b(hours|guarantee)\b/, 'Fragrance performance varies with formulation, application, skin and environment. Exact hours cannot be guaranteed.', null],
    [/\b(sillage)\b/, 'Sillage is the scent trail a fragrance leaves around or behind its wearer.', null],
    [/\b(projection)\b/, 'Projection describes how far a fragrance can be perceived around the wearer.', null],
    [/\b(edp|edt|eau de parfum|eau de toilette)\b/, 'Eau de parfum generally has a higher fragrance concentration than eau de toilette, but performance depends on the formulation.', null],
    [/\b(top notes?|heart notes?|base notes?|dry.down)\b/, 'Top notes shape the opening, heart notes the developing character, and base notes contribute to the dry-down.', null],
    [/\b(storage|sunlight|store my perfume|keep my perfume)\b/, 'Keep perfume tightly closed in a cool, dry place away from direct sunlight and excessive heat.', null],
    [/\b(layering|layer perfumes?|combine perfumes?)\b/, 'Try compatible fragrances in small amounts and assess the combination before applying more.', null]
  ];
  const recommendation = /\b(recommend|suggest|choose|find|i want|i need|looking for|which perfume|which fragrance|abeg)\b/.test(q);
  for (const [pattern, answer, path] of knowledge) {
    if (pattern.test(q) && (!recommendation || path !== null)) return reply(answer,'knowledge',[],path?[website+path]:[]);
  }
  if (/^(hi|hello|hey|how far|good morning)[.! ]*$/.test(q)) return reply('Hello! I am Amara. Tell me which fragrance style or budget you have in mind.','greeting');
  const selected = Object.keys(styles).filter(s => styles[s].test(q.replace(/golden rose(?: perfume)?/g,'')));
  const budgetCue = /\b(under|below|within|budget|up to|less than|not more than|i get|between|at least|above|over|cheaper)\b/.test(q);
  const explicitMoney = /(?:₦|ngn\s*)\d|\d\s*(?:k\b|thousand\b|naira\b|ngn\b)/.test(q);
  const excluded = /\b(without|avoid|do not like|don't like|not like|allerg(?:y|ic)|no (?:vanilla|oud|musk|sweet|woody|floral))\b/.test(q);
  if (!recommendation && !state.pending && !selected.length && !budgetCue) return reply('I do not have verified information to answer that accurately. I can assist with fragrance discovery, store information and shopping guidance.','clarification',[],[website+'/contact']);
  state.pending = true;
  if (excluded) state.exclusion = true;
  if (state.exclusion) return reply('I need verified notes or ingredient information to respect that exclusion. Missing information does not prove absence. Contact Golden Rose for confirmation, or start over to clear your preferences.','exclusion');
  if (selected.length > 1) return reply('Which of those fragrance styles should I prioritize?','clarify_style');
  if (selected.length === 1) state.style = selected[0];
  if (/\b(no budget|any price|remove budget)\b/.test(q)) state.budgetMinor = null;
  else if (budgetCue || explicitMoney) {
    const amounts = [...q.matchAll(/(?:₦\s*|ngn\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k\b|thousand\b|naira\b|ngn\b)?/g)];
    if (amounts.length !== 1 || /[$€£]|\b(usd|eur|gbp|dollars?|pounds?|euros?|between|at least|above|over|ml|hours?|bottles?)\b/.test(q)) return reply('Please specify one maximum budget in naira, for example within ₦20,000.','clarify_budget');
    const m = amounts[0];
    const amount = Number(m[1].replaceAll(',','')) * (['k','thousand'].includes(m[2])?1000:1) * 100;
    if (!Number.isSafeInteger(amount) || amount <= 0) return reply('Please enter a valid naira budget.','clarify_budget');
    state.budgetMinor = amount - (/\b(under|below|less than)\b/.test(q)?1:0);
  }
  if (!state.style) return reply('Do you prefer woody, floral, fresh, sweet, fruity, musk or amber fragrances?','clarify_style');
  if (catalogue === null) return reply('Retrieving the current published catalogue.','catalogue_required');
  const seen = new Set();
  const recs = [];
  for (const item of catalogue) {
    if (!item || typeof item.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.id) || typeof item.name !== 'string' || !item.name.trim() || seen.has(item.id)) continue;
    const description = typeof item.description === 'string' ? item.description : '';
    const category = typeof item.category === 'string' ? item.category : '';
    if (item.developmentOnly === true || /qa[\s_-]*test|synthetic qa|training fixture/i.test(item.name+' '+description)) continue;
    if (!styles[state.style].test(category+' '+description)) continue;
    if (!Array.isArray(item.variants) || !item.variants.some(v=>v?.currency==='NGN' && v.available!==false && Number.isSafeInteger(v.priceMinor) && v.priceMinor>=0 && (state.budgetMinor===null || v.priceMinor<=state.budgetMinor))) continue;
    seen.add(item.id);
    recs.push({id:item.id,name:item.name.slice(0,180),reason:'The published description or category matches your chosen scent style. At least one listed variant fits your budget, if specified.'});
    if (recs.length===4) break;
  }
  if (!recs.length) return reply('I could not verify a matching fragrance in the current published catalogue. Temporary test products are excluded. You can ask the store about other options.','no_match',[],[website+'/shop',website+'/contact']);
  return reply('Here are possible matches from the published catalogue. Check the specific bottle size, price and physical stock before ordering.','recommendations',recs,[website+'/shop']);
}