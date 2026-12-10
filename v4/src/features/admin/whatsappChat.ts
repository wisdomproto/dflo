const localChatUrl = 'http://whatsapp-collector.localhost:43971/';
const submissionIdPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function whatsappPhone(value?: string | null) {
  const phone = value?.trim().replace(/[\s().-]/g, '').replace(/^(?:\+|00)/, '');
  return phone && /^[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

export function whatsappChatUrl(submission?: { id: string; phone?: string | null }) {
  if (!submission) return localChatUrl;
  const params = new URLSearchParams({ submission: submission.id });
  const phone = whatsappPhone(submission.phone);
  if (phone) params.set('phone', phone);
  return `${localChatUrl}#${params}`;
}

export function readWhatsAppIntakeLink(hash: string) {
  const params = new URLSearchParams(hash.slice(1));
  if (!params.has('waPhone') && !params.has('waSubmission')) return null;
  return {
    phone: whatsappPhone(params.get('waPhone')),
    submissions: params.getAll('waSubmission').filter((id) => submissionIdPattern.test(id)),
  };
}
