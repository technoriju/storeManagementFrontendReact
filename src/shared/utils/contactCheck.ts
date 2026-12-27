/** What is wrong with a typed phone number or e-mail address, or null. Empty is allowed. */
export const contactError = (phone = '', email = ''): string | null => {
  const digits = phone.replace(/\D/g, '');
  if (phone.trim() && (!/^[+\d][\d\s()-]*$/.test(phone.trim()) || digits.length < 7 || digits.length > 15)) {
    return `The phone number "${phone.trim()}" is not correct. Use digits only, e.g. 9876543210`;
  }
  if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return `The e-mail address "${email.trim()}" is not correct, e.g. name@example.com`;
  }
  return null;
};
