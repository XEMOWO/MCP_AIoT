// Raw MQTT payloads remain untouched in communication history.
export function normalizeLedMode(value) {
  const mode=String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\ufffd\ufeff\u25a1]/g,'').trim().toLowerCase()
  return ['breath','gradient','rainbow','static','steady','set','none','off'].includes(mode)?mode:null
}
