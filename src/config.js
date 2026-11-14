'use strict';

// Business details shown across the site. Edit here, not in the templates.
const business = {
  name: 'DKC&P Eco Formulations Pvt. Ltd.',
  shortName: 'DKC&P Eco Formulations',
  founder: 'Dr. Krishan Chandra',
  tagline: 'For Farmers Seva',
  taglineHi: 'किसान सेवा',
  gst: '09AAKCD7940H1ZA',
  email: 'dkcpecoformulationspvtltd@gmail.com',
  address: 'E-45, Ground Floor, Sector 63, Noida, Uttar Pradesh, India',
  // Ten-digit Indian mobile numbers, shown as "+91 98185 55603".
  phones: ['9818555603', '9266300440', '9266300441', '9266300443'],
  landline: '+91 120 4574928',
  // Main WhatsApp number (country code, no plus) used for "order on WhatsApp" links.
  whatsapp: '919818555603',
  whatsappCatalogues: ['919818555603', '919266300440', '919266300441', '919266300443'],
};

const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

const nav = [
  { key: 'nav.home', path: '/' },
  { key: 'nav.shop', path: '/shop' },
  { key: 'nav.kachra', path: '/kachra-mitra-dkc' },
  { key: 'nav.contributions', path: '/key-contributions' },
  { key: 'nav.sevaks', path: '/our-kisan-sevaks' },
  { key: 'nav.videos', path: '/product-videos' },
  { key: 'nav.certificates', path: '/certificates' },
  { key: 'nav.about', path: '/about-us' },
  { key: 'nav.contact', path: '/contact-us' },
];

const footerLinks = [
  { key: 'nav.privacy', path: '/privacy-policy' },
  { key: 'nav.terms', path: '/terms-and-conditions' },
  { key: 'nav.refund', path: '/refund-policy' },
  { key: 'nav.shipping', path: '/shipping-policy' },
];

function formatPhone(p) {
  return '+91 ' + p.slice(0, 5) + ' ' + p.slice(5);
}

module.exports = { business, INDIAN_STATES, nav, footerLinks, formatPhone };
