const HOST="https://kolly01-golden-rose-amara.hf.space/gradio_api/call";
const isObject=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
function parseCompletion(text) {
  for(const block of text.replace(/\r\n/g,"\n").split("\n\n")){
    const lines=block.split("\n");
    const event=lines.find(x=>x.startsWith("event:"))?.slice(6).trim();
    if(event==="error")throw new Error("Hosted inference failed");
    if(event!=="complete")continue;
    const data=lines.filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trimStart()).join("\n");
    const output=JSON.parse(data);
    if(!Array.isArray(output)||output.length!==1)throw new Error("Unexpected model output");
    const result=typeof output[0]==="string"?JSON.parse(output[0]):output[0];
    if(!isObject(result)||result.ok!==true)throw new Error("Invalid model response");
    return result;
  }
  return null;
}
async function readLimited(response,max,stream=false){
  if(!response.body)throw new Error("Missing response");
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let text="",size=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>max)throw new Error("Response too large");
      text+=decoder.decode(value,{stream:true});
      if(stream){
        const normalized=text.replace(/\r\n/g,"\n");
        const last=normalized.lastIndexOf("\n\n");
        if(last>=0){
          const result=parseCompletion(normalized.slice(0,last+2));
          if(result)return result;
        }
      }
    }
    text+=decoder.decode();
    if(stream){const result=parseCompletion(text);if(!result)throw new Error("Missing completion");return result;}
    return JSON.parse(text);
  }finally{void reader.cancel().catch(()=>{});}
}
async function callHosted(token,endpoint,data){
  if(!/^hf_[A-Za-z0-9]+$/.test(token)||!["health","customer"].includes(endpoint))throw new Error("Invalid hosting configuration");
  const signal=AbortSignal.timeout(16000);
  const start=await fetch(HOST+"/"+endpoint,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({data}),signal,redirect:"error"});
  if(!start.ok)throw new Error("Hosted API unavailable");
  const queued=await readLimited(start,16384);
  if(typeof queued?.event_id!=="string"||!/^[a-zA-Z0-9_-]{1,128}$/.test(queued.event_id))throw new Error("Invalid event ID");
  const stream=await fetch(HOST+"/"+endpoint+"/"+queued.event_id,{headers:{Authorization:"Bearer "+token,Accept:"text/event-stream"},signal,redirect:"error"});
  if(!stream.ok)throw new Error("Hosted inference unavailable");
  return await readLimited(stream,65536,true);
}
function buildModelRequest(local,products){
  const state=local.state;
  if(local.route!=="recommendations"||!["woody","floral","fresh","sweet","fruity","musk","amber"].includes(state.style)||state.exclusion)return null;
  const allowed=new Set(local.recommendations.map(p=>p.id)),sent=new Set(),catalogue=[];
  for(const item of products){
    if(!isObject(item)||!allowed.has(item.id)||sent.has(item.id)||typeof item.name!=="string")continue;
    const variants=Array.isArray(item.variants)?item.variants.filter(v=>isObject(v)&&v.currency==="NGN"&&v.available!==false&&Number.isSafeInteger(v.priceMinor)&&v.priceMinor>=0&&(state.budgetMinor===null||v.priceMinor<=state.budgetMinor)).slice(0,4).map(v=>({priceMinor:v.priceMinor,currency:"NGN",sizeMl:typeof v.sizeMl==="number"?v.sizeMl:null})):[];
    if(!variants.length)continue;
    sent.add(item.id);
    catalogue.push({id:item.id,name:item.name.slice(0,180),brand:typeof item.brand==="string"?item.brand.slice(0,100):"",category:typeof item.category==="string"?item.category.slice(0,100):"",description:typeof item.description==="string"?item.description.slice(0,400):"",developmentOnly:false,variants});
    if(catalogue.length===4)break;
  }
  if(!catalogue.length)return null;
  const style=state.style==="sweet"?"gourmand":state.style;
  return {question:"Recommend a "+style+" fragrance.",catalogue,state:{style,budget_minor:state.budgetMinor,pending:true,exclusion:false}};
}
function mergeHosted(local,remote,input){
  if(remote?.route!=="model_recommendation"||!Array.isArray(remote.recommendations)||remote.recommendations.length<1||remote.recommendations.length>4)return null;
  const sent=new Set(input.catalogue.map(p=>p.id));
  const allowed=new Map(local.recommendations.filter(p=>sent.has(p.id)).map(p=>[p.id,p])),seen=new Set(),selected=[];
  for(const row of remote.recommendations){
    if(!isObject(row)||!allowed.has(row.id)||seen.has(row.id))return null;
    seen.add(row.id);selected.push(allowed.get(row.id));
  }
  return {...local,recommendations:selected,mode:"trained-model"};
}
export {callHosted,buildModelRequest,mergeHosted};
