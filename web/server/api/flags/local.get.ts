// This instance's local flag cache (called by /api/flags/instances on every peer).
export default defineEventHandler(() => localFlagState())
