import {readFile} from 'node:fs/promises';
import {activate} from './activate.mjs';
const [file,checksum]=process.argv.slice(2);
if(!file||!checksum||!process.env.COS_SOURCE_URL||!process.env.TECH_CHECK_URL||process.env.COS_SOURCE_URL===process.env.TECH_CHECK_URL)throw Error('Supply private manifest, approved checksum, and two distinct direct project connections');
const {Client}=(await import(process.env.TC_PG_DRIVER||'pg')).default;
const bytes=await readFile(file);
const source=new Client({connectionString:process.env.COS_SOURCE_URL}),tech=new Client({connectionString:process.env.TECH_CHECK_URL});
try{await source.connect();await tech.connect();await activate(source,tech,bytes,checksum);}
finally{await Promise.allSettled([tech.end(),source.end()]);}
