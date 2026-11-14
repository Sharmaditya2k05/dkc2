'use strict';
const { INDIAN_STATES } = require('./config');

function clean(v, max) {
  if (typeof v !== 'string') return '';
  // Drop control characters, collapse whitespace.
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function normaliseMobile(v) {
  let d = String(v || '').replace(/[^0-9]/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

// Returns { customer } or { errors: { field: code } }.
function validateCustomer(input) {
  const src = input && typeof input === 'object' ? input : {};
  const c = {
    name: clean(src.name, 80),
    mobile: normaliseMobile(src.mobile),
    email: clean(src.email, 120).toLowerCase(),
    address1: clean(src.address1, 200),
    address2: clean(src.address2, 200),
    city: clean(src.city, 60),
    state: clean(src.state, 60),
    pincode: String(src.pincode || '').replace(/[^0-9]/g, ''),
    notes: clean(src.notes, 500),
  };
  const errors = {};
  if (c.name.length < 2) errors.name = 'required';
  if (!/^[6-9][0-9]{9}$/.test(c.mobile)) errors.mobile = 'invalid';
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email)) errors.email = 'invalid';
  if (c.address1.length < 5) errors.address1 = 'required';
  if (c.city.length < 2) errors.city = 'required';
  if (!INDIAN_STATES.includes(c.state)) errors.state = 'required';
  if (!/^[1-9][0-9]{5}$/.test(c.pincode)) errors.pincode = 'invalid';
  if (Object.keys(errors).length) return { errors };
  return { customer: c };
}

function validateEnquiry(input) {
  const src = input && typeof input === 'object' ? input : {};
  const e = {
    name: clean(src.name, 80),
    phone: normaliseMobile(src.phone),
    email: clean(src.email, 120).toLowerCase(),
    message: typeof src.message === 'string' ? src.message.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 2000) : '',
  };
  if (e.name.length < 2 || !/^[6-9][0-9]{9}$/.test(e.phone) || e.message.length < 2) return { error: true, values: e };
  if (e.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.email)) return { error: true, values: e };
  return { enquiry: e };
}

module.exports = { validateCustomer, validateEnquiry, clean, normaliseMobile };
