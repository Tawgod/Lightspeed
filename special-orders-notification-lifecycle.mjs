// Existing Orders database transaction; a bot report is not independent delivery proof.
// Never invoke this for test notifications. Test sends belong to the shared owner.
const id=v=>typeof v==='string'&&/^[1-9]\d{0,18}$/.test(v);
const snowflake=v=>typeof v==='string'&&/^[1-9]\d{16,19}$/.test(v);
const failure=(status,error)=>({status,body:{error,retryAllowed:false}});
export async function completeReadyDiscordReport({pool,notificationId,success,externalId,error}={}){
 if(!id(notificationId)||typeof success!=='boolean'||(success&&!snowflake(externalId)))return failure(400,'Invalid Discord completion report.');
 let client,commitAttempted=false,discard=false;
 try{
  client=await pool.connect();await client.query('BEGIN');
  // Lock the order item before changing its notification, matching ready-review order.
  const target=(await client.query("SELECT special_order_item_id FROM notifications WHERE id=$1 AND channel='DISCORD_READY' AND status='SENDING'",[notificationId])).rows[0];
  if(!target){await client.query('ROLLBACK');return failure(409,'Discord notification is not in SENDING state. Inspect history.');}
  const itemId=target.special_order_item_id;
  const item=itemId==null?null:(await client.query('SELECT id,status,completed_at,cancelled_at FROM special_order_items WHERE id=$1 FOR UPDATE',[itemId])).rows[0];
  const reported=await client.query(success
   ? "UPDATE notifications SET status='SENT',external_message_id=$2,sent_at=now(),error=NULL WHERE id=$1 AND channel='DISCORD_READY' AND status='SENDING' AND special_order_item_id IS NOT DISTINCT FROM $3::bigint RETURNING *"
   : "UPDATE notifications SET status='ERROR',error=$2 WHERE id=$1 AND channel='DISCORD_READY' AND status='SENDING' AND special_order_item_id IS NOT DISTINCT FROM $3::bigint RETURNING *",
   [notificationId,success?externalId:typeof error==='string'?error.slice(0,1800):null,itemId]);
  if(!reported.rows[0]){await client.query('ROLLBACK');return failure(409,'Discord notification changed. Inspect history.');}
  if(success&&item&&['RECEIVED','HELD'].includes(item.status)&&!item.completed_at&&!item.cancelled_at){
   const updated=await client.query("UPDATE special_order_items SET status='CUSTOMER_NOTIFIED',updated_at=now() WHERE id=$1 AND status=$2 AND completed_at IS NULL AND cancelled_at IS NULL RETURNING id",[itemId,item.status]);
   if(updated.rows.length!==1)throw Error('Order changed during completion');
   await client.query("INSERT INTO order_status_history (special_order_item_id,old_status,new_status,note,changed_by) VALUES ($1,$2,'CUSTOMER_NOTIFIED','Discord ready notification reported sent','discord-bot')",[itemId,item.status]);
  }
  commitAttempted=true;await client.query('COMMIT');
  return {status:200,body:reported.rows[0]};
 }catch{
  if(client&&!commitAttempted){try{await client.query('ROLLBACK')}catch{discard=true}}
  if(commitAttempted)discard=true;
  return failure(409,'Discord completion outcome requires inspection. Do not retry automatically.');
 }finally{if(client)client.release(discard);}
}
