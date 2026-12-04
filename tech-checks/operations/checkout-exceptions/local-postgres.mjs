// Optional native multi-session test. Always initializes a disposable local cluster.
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir,userInfo} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
export async function localPostgres(t) {
 const bin=process.env.TC_PG_BIN;
 if(!bin)return;
 const {Client}= (await import(process.env.TC_PG_DRIVER || 'pg')).default;
 const dir=await mkdtemp(join(tmpdir(),'tc-inventory-pg-'));
 const data=join(dir,'data');
 const command=(name,...args)=>execFileSync(join(bin,name),args,{stdio:'pipe'});

 command('initdb','-D',data,'--no-locale','-E','UTF8','-A','trust');
 command('pg_ctl','-D',data,'-l',join(dir,'pg.log'),'-o',"-k "+dir+" -c listen_addresses='' -c unix_socket_permissions=0700 -c max_prepared_transactions=2",'-w','start');

 const connect=async()=>{
  const client=new Client({host:dir,user:userInfo().username,database:'postgres',port:5432});await client.connect();
  return {query:(sql,args=[])=>client.query(sql,args.map(a=>Array.isArray(a)?JSON.stringify(a):a)),
   exec:sql=>client.query(sql),close:()=>client.end()};
 };
 const db=await connect();return {...db,connect,close:async()=>{await db.close();command('pg_ctl','-D',data,'-w','stop');await rm(dir,{recursive:true,force:true});}};
}
