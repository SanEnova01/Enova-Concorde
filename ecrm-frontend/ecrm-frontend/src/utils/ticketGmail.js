// Enlace al correo original de un ticket creado desde Gmail (marca [GMAIL_ID: ...] en la descripción)
export function getGmailUrl(description) {
  const match = String(description || '').match(/\[GMAIL_ID:\s*([a-zA-Z0-9]+)\]/);
  return match ? `https://mail.google.com/mail/u/1/#all/${match[1]}` : null;
}
