import {grounded as legacy} from './engine.js';
const terms={"woody":["woody","woodsy","oud","cedar","sandalwood","vetiver"],"floral":["floral","rose","jasmine","peony","tuberose"],"fresh":["fresh","citrus","bergamot","lemon","marine","aquatic","green"],"sweet":["sweet","gourmand","vanilla","caramel","chocolate"],"fruity":["fruity","peach","pear","mango","berries"],"musk":["musk","musky","clean","linen","powdery"],"amber":["amber","spicy","resin","cardamom","incense"]};
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function normalize(prior){
  return {style:Object.hasOwn(terms,prior?.style)?prior.style:null,budgetMinor:Number.isSafeInteger(prior?.budgetMinor)&&prior.budgetMinor>=0?prior.budgetMinor:null,budgetMinMinor:Number.isSafeInteger(prior?.budgetMinMinor)&&prior.budgetMinMinor>=0?prior.budgetMinMinor:null,occasion:["work","evening","gift","everyday"].includes(prior?.occasion)?prior.occasion:null,pending:prior?.pending===true,exclusion:prior?.exclusion===true};
}
function getTerms(s){return s.style?terms[s.style]:s.occasion==="work"?["office","work","subtle","light","fresh","clean","musk"]:s.occasion==="evening"?["evening","night","amber","oud","warm"]:[]}
function readBudget(q){
  if(/\b(no budget|any price|remove budget)\b/.test(q))return {min:null,max:null};
  const range=q.match(/(?:\bbetween\s+)?(?:₦|ngn\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|thousand)?\s*(?:naira\s*)?(?:-|–|—|\bto\b|\band\b)\s*(?:₦|ngn\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|thousand)?\s*(?:naira|ngn)?/i);
  const minor=(n,s)=>Math.round(Number(n.replaceAll(",",""))*(s?1000:1)*100);
  const cue=/₦|\b(ngn|naira|budget|under|below|within|between|up to|less than|not more than|at least|above)\b|\d\s*k\b/.test(q);
  if(!cue&&!range)return undefined;
  if(/[$€£]|\b(usd|gbp|eur|dollars?|pounds?|euros?)\b/.test(q))return false;
  if(range){if(Boolean(range[2])!==Boolean(range[4])&&Number(range[1].replaceAll(",",""))<1000&&Number(range[3].replaceAll(",",""))<1000)return false;const min=minor(range[1],range[2]),max=minor(range[3],range[4]);return Number.isSafeInteger(min)&&Number.isSafeInteger(max)&&min>=0&&max>=min?{min,max}:false;}
  const m=[...q.matchAll(/(?:₦\s*|ngn\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand\b|naira\b|ngn\b)?/g)];
  if(!m.length)return undefined;
  if(m.length!==1||/\b(ml|hours?|bottles?)\b/.test(q))return false;
  const v=minor(m[0][1],["k","thousand"].includes(m[0][2]));
  if(!Number.isSafeInteger(v)||v<=0)return false;
  if(/\b(at least|above)\b/.test(q))return {min:v+(/\babove\b/.test(q)?1:0),max:null};
  return {min:null,max:v-(/\b(under|below|less than)\b/.test(q)?1:0)};
}
function converse(question,prior,catalogue=null){
  const s=normalize(prior),q=question.trim().toLowerCase(),website="https://golden-rose-perfume.vercel.app";
  const reply=(answer,route,recommendations=[],sources=[])=>({ok:true,answer,route,recommendations,sources,state:{...s},mode:"grounded-pilot"});
  if(/^(hi|hey|hello|hiya|good morning|good afternoon|good evening|how far)[!. ]*$/.test(q))return reply("Hi! Lovely to meet you. Are you looking for a new everyday fragrance, something for a special occasion, or just exploring?","greeting");
  if(/^(thanks|thank you|okay|ok|great|nice|cool)[!. ]*$/.test(q))return reply("You're welcome! Tell me if you'd like to explore another scent or narrow down your choices.","acknowledgement");
  if(/^(start over|new conversation|reset conversation)[!. ]*$/.test(q)){Object.assign(s,normalize(null));return reply("Of course. What kind of fragrance would you like to explore?","reset");}
  const old=legacy(question,prior);
  if(["privacy","knowledge"].includes(old.route))return {...old,state:s};
  const wants=/\b(recommend|suggest|choose|find|show|looking for|i want|i need|trying to|what.*perfume|what.*fragrance|smell good|abeg|which.*scent)\b/.test(q);
  const selected=Object.keys(terms).filter(k=>terms[k].some(t=>new RegExp("\\b"+t+"\\b","i").test(q.replace(/golden rose(?: perfume)?/g,""))));
  const budget=readBudget(q);
  if(budget===false)return reply("I can help with that. Could you give me your budget in naira, for example ₦10,000 to ₦20,000?","clarify_budget");
  if(budget){s.budgetMinor=budget.max;s.budgetMinMinor=budget.min;}
  if(/\b(work|office|professional)\b/.test(q))s.occasion="work";else if(/\b(gift|present)\b/.test(q))s.occasion="gift";else if(/\b(evening|date night|party)\b/.test(q))s.occasion="evening";else if(/\b(everyday|daily)\b/.test(q))s.occasion="everyday";
  if(/\b(without|avoid|do not like|don't like|not like|allerg(?:y|ic)|no (?:vanilla|oud|musk|sweet|woody|floral))\b/.test(q))s.exclusion=true;
  if(s.exclusion)return reply("I want to respect that preference. We need reliable note or ingredient details before recommending a fragrance with that exclusion. Would you like help checking the product information?","exclusion");
  if(selected.length===1)s.style=selected[0];
  if(selected.length>1)return reply("Those are lovely scent directions. Which would you like me to prioritize: "+selected.join(", ")+"?","clarify_style");
  if(!wants&&!selected.length&&!budget&&!s.occasion&&!s.pending)return reply("I'd be happy to help you find something you enjoy. Are you interested in a particular perfume, scent family, occasion or price range?","clarification");
  s.pending=true;
  if(!s.style&&!s.occasion&&!wants)return reply("Got it — I'll keep your budget in mind. Do you tend to like fresh, woody, floral or sweet fragrances?","clarify_style");
  if(!s.style&&!s.occasion&&s.budgetMinor===null&&s.budgetMinMinor===null)return reply("Absolutely. Let's find a scent that feels like you. Do you prefer something clean and fresh, warm and woody, or soft and sweet?","clarify_style");
  if(catalogue===null)return reply("I'm checking the collection for you.","catalogue_required");
  const wanted=getTerms(s),seen=new Set(),recs=[];
  for(const p of catalogue){
    if(!p||typeof p.id!=="string"||!UUID.test(p.id)||typeof p.name!=="string"||seen.has(p.id))continue;
    const hay=[p.name,p.description,p.category,p.brand].filter(x=>typeof x==="string").join(" ").toLowerCase();
    if(/qa[\s_-]*test|synthetic qa|training fixture|golden rose qa brand/.test(hay))continue;
    if(wanted.length&&!wanted.some(t=>new RegExp("\\b"+t+"\\b","i").test(hay)))continue;
    if(!Array.isArray(p.variants)||!p.variants.some(v=>v?.currency==="NGN"&&v.available!==false&&Number.isSafeInteger(v.priceMinor)&&v.priceMinor>=(s.budgetMinMinor??0)&&(s.budgetMinor===null||v.priceMinor<=s.budgetMinor)))continue;
    seen.add(p.id);recs.push({id:p.id,name:p.name.slice(0,180),reason:s.style?"The published fragrance information matches your "+s.style+" preference.":s.occasion==="work"?"The published description contains notes associated with lighter or everyday fragrance styles.":"An option within your current shopping preferences."});
    if(recs.length>=4)break;
  }
  if(!recs.length)return reply("I couldn't find a confirmed match in the current collection. We can try another scent family or a different budget — would you like me to broaden the search?","no_match",[],[website+"/shop",website+"/contact"]);
  return reply("I've picked a few fragrances worth exploring"+(s.occasion==="work"?" for your workday":"")+". Tap any option below to see the available sizes and prices, and check availability before ordering.","recommendations",recs,[website+"/shop"]);
}
export {converse as grounded,getTerms};