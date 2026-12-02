// Timeclock canonical directory synchronization. No independent identity/authorization service.
// Existing caller owns admission and the Lightspeed read. Never infer identity from a name.
export async function syncEmployeeDirectory({pool,users,nameOf}={}) {
  if(!Array.isArray(users)||typeof nameOf!=='function'||typeof pool?.connect!=='function')throw TypeError('Invalid employee synchronization');
  const client=await pool.connect();let inserted=0,updated=0,skipped=0;
  try{
    await client.query('BEGIN');
    for(const user of users){
      const lightspeedId=String(user?.id||user?.user_id||user?.userId||'').trim();
      const name=nameOf(user);
      if(!lightspeedId||typeof name!=='string'||!name.trim()){skipped++;continue;}
      const key=name.toLowerCase().replace(/\s+/g,' ');
      const found=await client.query('SELECT id::text AS id,name,name_key,active FROM employees WHERE lightspeed_user_id=$1 LIMIT 1 FOR UPDATE',[lightspeedId]);
      if(found.rows.length){
        const row=found.rows[0];
        // Name-only synchronization never changes employment, identity link or PIN.
        if(row.name===name&&row.name_key===key){skipped++;continue;}
        const collision=await client.query('SELECT id FROM employees WHERE name_key=$1 AND id<>$2::bigint LIMIT 1 FOR UPDATE',[key,row.id]);
        if(collision.rows.length){skipped++;continue;}
        const result=await client.query('UPDATE employees SET name=$2,name_key=$3 WHERE id=$1::bigint AND lightspeed_user_id=$4 RETURNING id',[row.id,name,key,lightspeedId]);
        if(result.rowCount!==1)throw Error('Employee link changed during synchronization');
        updated++;
      }else{
        // Same-name unlinked or differently linked records require authorized manual linking.
        const collision=await client.query('SELECT id FROM employees WHERE name_key=$1 LIMIT 1 FOR UPDATE',[key]);
        if(collision.rows.length){skipped++;continue;}
        const result=await client.query('INSERT INTO employees(lightspeed_user_id,name,name_key,active) VALUES ($1,$2,$3,TRUE) ON CONFLICT DO NOTHING RETURNING id',[lightspeedId,name,key]);
        if(result.rowCount===1)inserted++;else skipped++;
      }
    }
    await client.query('COMMIT');return {total:users.length,inserted,updated,skipped};
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
}
