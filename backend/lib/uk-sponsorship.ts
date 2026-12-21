import { Buffer } from "node:buffer";

export const UK_SPONSORSHIP_DOCUMENT_TYPES = [
  "NATIONALITY_EVIDENCE", "PASSPORT", "VISA",
  "CERTIFICATE_OF_SPONSORSHIP", "RIGHT_TO_WORK", "JOB_CONTRACT",
] as const;
export type UkSponsorshipDocumentType = (typeof UK_SPONSORSHIP_DOCUMENT_TYPES)[number];
export type UkSponsorshipContentType = "application/pdf" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
export const MAX_SPONSORSHIP_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_SPONSORSHIP_REQUEST_BYTES = 60 * 1024 * 1024 + 128 * 1024;
export const UK_SPONSORSHIP_DOCUMENT_FIELDS: Record<UkSponsorshipDocumentType,string> = {
  NATIONALITY_EVIDENCE:"nationality_evidence", PASSPORT:"passport", VISA:"visa",
  CERTIFICATE_OF_SPONSORSHIP:"certificate_of_sponsorship", RIGHT_TO_WORK:"right_to_work", JOB_CONTRACT:"job_contract",
};
const ALLOWED_CONTENT_TYPES = new Set<UkSponsorshipContentType>(["application/pdf","image/jpeg","image/png","image/webp","text/plain"]);
export type ValidatedSponsorshipDocument = { documentType:UkSponsorshipDocumentType;fileName:string;contentType:UkSponsorshipContentType;bytes:Buffer; };
export function isUkCountry(value:unknown):boolean{return typeof value==="string"&&["united kingdom","uk","gb"].includes(value.trim().toLowerCase());}
export function isSponsorshipDocumentType(value:string):value is UkSponsorshipDocumentType{return(UK_SPONSORSHIP_DOCUMENT_TYPES as readonly string[]).includes(value);}
export function isValidIsoDate(value:unknown):value is string {
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const parsed=new Date(`${value}T00:00:00.000Z`);
 return !Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
function detectContentType(bytes:Buffer):UkSponsorshipContentType|null{
 if(bytes.length>=20&&bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))&&bytes.subarray(-12).equals(Buffer.from([0,0,0,0,0x49,0x45,0x4e,0x44,0xae,0x42,0x60,0x82])))return"image/png";
 if(bytes.length>=4&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff&&bytes[bytes.length-2]===0xff&&bytes[bytes.length-1]===0xd9)return"image/jpeg";
 if(bytes.length>=20&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP"&&bytes.readUInt32LE(4)===bytes.length-8&&["VP8 ","VP8L","VP8X"].includes(bytes.toString("ascii",12,16)))return"image/webp";
 if(bytes.length>=8&&bytes.subarray(0,5).toString("ascii")==="%PDF-"&&!bytes.includes(0)&&bytes.toString("latin1").includes("%%EOF"))return"application/pdf";
 if(bytes.length>0&&!bytes.includes(0)){try{const decoded=new TextDecoder("utf-8",{fatal:true}).decode(bytes);if(!decoded.includes("\uFFFD"))return"text/plain";}catch{return null;}}
 return null;
}
export function sanitizeSponsorshipFileName(value:string):string{
 const leaf=value.replace(/\\/g,"/").split("/").pop()??"document";
 return leaf.normalize("NFKC").replace(/[^\p{L}\p{N} ._()-]/gu,"_").replace(/\s+/g," ").trim().replace(/^\.+/,"").slice(0,180)||"document";
}
export async function readSponsorshipUpload(request:Request):Promise<
 |{ok:true;nationality:string;passportExpiryDate:string|null;visaExpiryDate:string|null;documents:ValidatedSponsorshipDocument[]}
 |{ok:false;status:400|413;message:string}
>{
 if(!(request.headers.get("content-type")||"").toLowerCase().startsWith("multipart/form-data;"))return{ok:false,status:400,message:"Upload sponsorship evidence using multipart form data."};
 const length=request.headers.get("content-length");
 if(length!==null){if(!/^\d+$/.test(length.trim()))return{ok:false,status:400,message:"Invalid upload size."};if(Number(length)>MAX_SPONSORSHIP_REQUEST_BYTES)return{ok:false,status:413,message:"The total sponsorship upload exceeds the 60 MB limit."};}
 const reader=request.body?.getReader();if(!reader)return{ok:false,status:400,message:"The sponsorship upload is empty."};
 const chunks:Uint8Array[]=[];let total=0;
 try{while(true){const{done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_SPONSORSHIP_REQUEST_BYTES){try{await reader.cancel();}catch{}return{ok:false,status:413,message:"The total sponsorship upload exceeds the 60 MB limit."};}chunks.push(value);}}
 catch{return{ok:false,status:400,message:"Unable to read sponsorship evidence."};}finally{try{reader.releaseLock();}catch{}}
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 let form:FormData;try{form=await new Request(request.url,{method:"POST",headers:request.headers,body:bytes.buffer}).formData();}catch{return{ok:false,status:400,message:"The sponsorship upload is malformed."};}
 const allowed=new Set(["nationality","passport_expiry_date","visa_expiry_date",...Object.values(UK_SPONSORSHIP_DOCUMENT_FIELDS)]);
 if(Array.from(form.keys()).some(key=>!allowed.has(key)))return{ok:false,status:400,message:"The upload contains an unsupported field."};
 const raw=form.get("nationality");const nationality=typeof raw==="string"?raw.trim().replace(/\s+/g," "):"";
 if(nationality.length<2||nationality.length>120)return{ok:false,status:400,message:"Nationality is required (2–120 characters)."};
 function date(field:string):string|null|false{const v=form.get(field);if(v===null||v==="")return null;return typeof v==="string"&&isValidIsoDate(v)?v:false;}
 const passportExpiryDate=date("passport_expiry_date"),visaExpiryDate=date("visa_expiry_date");
 if(passportExpiryDate===false||visaExpiryDate===false)return{ok:false,status:400,message:"Passport and visa expiry dates must be valid dates."};
 const documents:ValidatedSponsorshipDocument[]=[];
 for(const[type,field]of Object.entries(UK_SPONSORSHIP_DOCUMENT_FIELDS) as [UkSponsorshipDocumentType,string][]){
  const value=form.get(field);if(value===null||value==="")continue;
  if(!(value instanceof File)||value.size<1)return{ok:false,status:400,message:`Select a valid file for ${field.replace(/_/g," ")}.`};
  if(value.size>MAX_SPONSORSHIP_DOCUMENT_BYTES)return{ok:false,status:413,message:"Each sponsorship document must be no larger than 10 MB."};
  const data=Buffer.from(await value.arrayBuffer()),detected=detectContentType(data);
  if(!detected||detected!==value.type||!ALLOWED_CONTENT_TYPES.has(detected))return{ok:false,status:400,message:`The ${field.replace(/_/g," ")} file must be a genuine PDF, JPEG, PNG, WebP, or UTF-8 text file.`};
  documents.push({documentType:type,fileName:sanitizeSponsorshipFileName(value.name||"document"),contentType:detected,bytes:data});
 }
 return{ok:true,nationality,passportExpiryDate,visaExpiryDate,documents};
}
