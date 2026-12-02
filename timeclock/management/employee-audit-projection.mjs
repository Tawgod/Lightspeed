// Timeclock-owned audit projections. Never serialize a complete employee row.
// These are audit-only; they do not authorize or perform any employee mutation.
function linkState(row) {
  return {
    employeeId: String(row.id),
    discordUserId: row.discord_user_id ?? null,
    discordUsername: row.discord_username ?? null,
    discordDisplayName: row.discord_display_name ?? null,
    pinAssigned: Boolean(row.pin_hash)
  };
}
export function employeeLinkAudit(before, after) {
  return {
    before: linkState(before),
    after: { ...linkState(after), pinChanged: before.pin_hash !== after.pin_hash }
  };
}
export function employeePtoAudit(row) {
  return { employeeId: String(row.id), ptoEligible: row.pto_eligible };
}
