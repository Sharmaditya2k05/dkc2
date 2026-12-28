'use strict';

// Interface text. English and Hindi are in the table below; Marathi, Gujarati,
// Bengali, Tamil and Kannada each have a file in ./locales. Long page content
// and product descriptions are stored as written by the business (many are
// already bilingual); the website assistant can explain them in any of these
// languages.
const LANGS = [
  { code: 'en', name: 'English', english: 'English' },
  { code: 'hi', name: 'हिन्दी', english: 'Hindi' },
  { code: 'mr', name: 'मराठी', english: 'Marathi' },
  { code: 'gu', name: 'ગુજરાતી', english: 'Gujarati' },
  { code: 'bn', name: 'বাংলা', english: 'Bengali' },
  { code: 'ta', name: 'தமிழ்', english: 'Tamil' },
  { code: 'kn', name: 'ಕನ್ನಡ', english: 'Kannada' },
];
const LANG_CODES = LANGS.map((l) => l.code);
// Matches a language prefix at the start of a path: "/ta", "/ta/shop", "/ta?x=1".
const LANG_PREFIX = new RegExp('^/(' + LANG_CODES.filter((c) => c !== 'en').join('|') + ')(?=/|\\?|$)');

const strings = {
  'nav.home': ['Home', 'होम'],
  'nav.shop': ['Shop', 'दुकान'],
  'nav.kachra': ['Kachra Mitra-DKC', 'कचरा मित्र-DKC'],
  'nav.contributions': ['Key Contributions', 'प्रमुख योगदान'],
  'nav.sevaks': ['Our Kisan Sevaks', 'हमारे किसान सेवक'],
  'nav.videos': ['Product Videos', 'प्रोडक्ट वीडियो'],
  'nav.certificates': ['Certificates', 'प्रमाणपत्र'],
  'nav.about': ['About Us', 'हमारे बारे में'],
  'nav.contact': ['Contact Us', 'संपर्क करें'],
  'nav.privacy': ['Privacy Policy', 'गोपनीयता नीति'],
  'nav.terms': ['Terms and Conditions', 'नियम और शर्तें'],
  'nav.refund': ['Refund Policy', 'रिफंड नीति'],
  'nav.shipping': ['Shipping Policy', 'शिपिंग नीति'],
  'nav.menu': ['Menu', 'मेन्यू'],
  'nav.cart': ['Cart', 'कार्ट'],

  'nav.language': ['Language', 'भाषा'],
  'brand.tagline': ['For Farmers Seva', 'किसान सेवा'],

  'top.strip': ['Get 100% original products by Dr. Krishan Chandra. Call or WhatsApp to order:', 'डॉ. कृष्ण चंद्र जी के 100% ओरिजिनल उत्पाद प्राप्त करें। ऑर्डर के लिए कॉल / व्हाट्सऐप करें:'],

  'home.hero.title': ['100% original mother cultures by Dr. Krishan Chandra', 'डॉ. कृष्ण चंद्र जी के 100% ओरिजिनल मदर कल्चर'],
  'home.hero.sub': ['Organic farming inputs that farmers can multiply themselves, season after season.', 'जैविक खेती के ऐसे कल्चर जिन्हें किसान स्वयं बार-बार तैयार कर सकते हैं।'],
  'home.hero.cta': ['View products', 'उत्पाद देखें'],
  'home.hero.whatsapp': ['Order on WhatsApp', 'व्हाट्सऐप पर ऑर्डर करें'],
  'home.card.shop': ['Shop DKC products', 'DKC उत्पाद खरीदें'],
  'home.card.shop.sub': ['Mother cultures delivered across India', 'पूरे भारत में डिलीवरी'],
  'home.card.contrib': ['Key contributions to the Nation', 'राष्ट्र के लिए प्रमुख योगदान'],
  'home.card.contrib.sub': ['Three decades of research for farmers', 'किसानों के लिए तीन दशकों का शोध'],
  'home.card.sevaks': ['Farmer services: Kisan Sevaks', 'किसान सेवा: किसान सेवक'],
  'home.card.sevaks.sub': ['Buy from an authorised Kisan Sevak near you', 'अपने नज़दीकी अधिकृत किसान सेवक से खरीदें'],
  'home.featured': ['Popular mother cultures', 'लोकप्रिय मदर कल्चर'],
  'home.viewall': ['View all products', 'सभी उत्पाद देखें'],
  'home.how.title': ['How to order', 'ऑर्डर कैसे करें'],
  'home.how.1': ['Choose your products and add them to the cart.', 'अपने उत्पाद चुनें और कार्ट में जोड़ें।'],
  'home.how.2': ['Enter your delivery address.', 'अपना डिलीवरी पता भरें।'],
  'home.how.3': ['Pay securely with {gateway} (UPI, cards, net banking) or scan our UPI QR code.', '{gateway} (UPI, कार्ड, नेट बैंकिंग) से सुरक्षित भुगतान करें या हमारा UPI QR कोड स्कैन करें।'],
  'home.how.4': ['{gateway} payments are confirmed instantly. No screenshot needed.', '{gateway} भुगतान तुरंत कन्फर्म हो जाता है। स्क्रीनशॉट भेजने की ज़रूरत नहीं।'],
  'home.meet': ['Meet Dr. Krishan Chandra', 'डॉ. कृष्ण चंद्र से मिलिए'],
  'home.connect': ['Connect with him directly on WhatsApp', 'व्हाट्सऐप पर सीधे संपर्क करें'],
  'home.pricelist': ['Price list', 'मूल्य सूची'],
  'home.videos': ['Product videos and farmer testimonials', 'प्रोडक्ट वीडियो और किसानों के अनुभव'],
  'home.more': ['Read more', 'और पढ़ें'],
  'top.strip2': ['Get 100% original products by Dr. Krishan Chandra · Call or WhatsApp', 'डॉ. कृष्ण चंद्र जी के 100% ओरिजिनल उत्पाद · कॉल या व्हाट्सऐप करें'],
  'nav.more': ['More', 'और'],
  'nav.search': ['Search products', 'उत्पाद खोजें'],
  'home.h.title': ['100% organic farming with Dr. Krishan Chandra’s original mother cultures', 'डॉ. कृष्ण चंद्र जी के ओरिजिनल मदर कल्चर से 100% जैविक खेती'],
  'home.h.sub': ['Trusted by over 10 lakh farmers for healthier soil, stronger crops and lower costs.', '10 लाख से ज़्यादा किसानों का भरोसा: स्वस्थ मिट्टी, मज़बूत फसल और कम लागत।'],
  'home.h.shop': ['Shop now', 'अभी खरीदें'],
  'stat.farmers': ['farmers', 'किसान'],
  'stat.years': ['25+ years', '25+ वर्ष'],
  'stat.years.sub': ['of research', 'का शोध'],
  'stat.honour': ['Honoured by', 'सम्मानित'],
  'stat.gadkari': ['Shri Nitin Gadkari', 'श्री नितिन गडकरी द्वारा'],
  'stat.india': ['Made in India', 'भारत में निर्मित'],
  'home.q.shop': ['Shop products', 'उत्पाद खरीदें'],
  'home.q.contrib': ['Key contributions to the nation', 'राष्ट्र के लिए प्रमुख योगदान'],
  'home.q.sevaks': ['Meet our Kisan Sevaks', 'हमारे किसान सेवकों से मिलें'],
  'home.p.eyebrow': ['Our products', 'हमारे उत्पाद'],
  'home.p.title': ['Scientifically proven, farmer trusted', 'वैज्ञानिक रूप से प्रमाणित, किसानों का भरोसा'],
  'home.f.eyebrow': ['Meet the founder', 'संस्थापक से मिलिए'],
  'home.f.badge': ['Harit Krishi Guru', 'हरित कृषि गुरु'],
  'home.f.bio': ['A scientist in organic farming, waste management and bio-fertilizers, and the inventor of OWDC. He has dedicated his life to practical and sustainable solutions for Indian farmers.', 'जैविक खेती, कचरा प्रबंधन और जैव-उर्वरकों के वैज्ञानिक और OWDC के आविष्कारक। उन्होंने अपना जीवन भारतीय किसानों के लिए व्यावहारिक और टिकाऊ समाधानों को समर्पित किया है।'],
  'home.f.story': ['Read his story', 'उनकी कहानी पढ़ें'],
  'home.f.honour': ['for his pioneering work in organic farming and waste management.', 'जैविक खेती और कचरा प्रबंधन में अग्रणी कार्य के लिए।'],
  'ben.soil': ['Improve soil health', 'मिट्टी की उर्वरता बढ़ाएं'],
  'ben.yield': ['Higher crop yield', 'अधिक उत्पादन पाएं'],
  'ben.waste': ['Convert waste to wealth', 'कचरे को उपयोगी खाद में बदलें'],
  'home.v.eyebrow': ['Watch & learn', 'देखें और सीखें'],
  'home.v.title': ['Product videos for better farming', 'बेहतर खेती के लिए प्रोडक्ट वीडियो'],
  'home.v.cta': ['Watch videos', 'वीडियो देखें'],
  'home.help.title': ['Have a question about your crop?', 'अपनी फसल के बारे में कोई सवाल है?'],
  'home.help.sub': ['Talk to our experts for the right solution.', 'सही समाधान के लिए हमारे विशेषज्ञों से बात करें।'],
  'home.help.call': ['Call now', 'अभी कॉल करें'],
  'home.help.wa': ['WhatsApp us', 'व्हाट्सऐप करें'],
  'footer.shop': ['Shop', 'दुकान'],
  'footer.all': ['All products', 'सभी उत्पाद'],
  'footer.company': ['Company', 'कंपनी'],
  'footer.help': ['Help', 'सहायता'],
  'footer.pay': ['Payment methods', 'भुगतान के तरीके'],
  'footer.wacat': ['WhatsApp catalogue', 'व्हाट्सऐप कैटलॉग'],
  'product.mrp': ['MRP', 'एमआरपी'],
  'product.save': ['Save {amount}', '{amount} की बचत'],
  'product.range': ['(1 – {max} units)', '(1 – {max} यूनिट)'],
  'product.about': ['About this product', 'इस उत्पाद के बारे में'],
  'trust.original': ['100% original', '100% ओरिजिनल'],
  'trust.secure': ['Secure payment', 'सुरक्षित भुगतान'],
  'trust.delivery': ['Delivery across India', 'पूरे भारत में डिलीवरी'],
  'trust.support': ['Expert support', 'विशेषज्ञ सहायता'],

  'shop.title': ['Shop', 'दुकान'],
  'shop.intro': ["Dr. Krishan Chandra's original mother cultures for 100% organic farming.", 'डॉ. कृष्ण चंद्र जी के ओरिजिनल मदर कल्चर, 100% जैविक खेती के लिए।'],
  'shop.all': ['All products', 'सभी उत्पाद'],
  'shop.search': ['Search products', 'उत्पाद खोजें'],
  'shop.none': ['No products match your search.', 'आपकी खोज से कोई उत्पाद नहीं मिला।'],
  'shop.incl': ['Inclusive of GST', 'GST सहित'],
  'shop.inclShort': ['Incl. GST', 'GST सहित'],

  'product.add': ['Add to cart', 'कार्ट में जोड़ें'],
  'product.buy': ['Buy now', 'अभी खरीदें'],
  'product.added': ['Added to cart', 'कार्ट में जोड़ा गया'],
  'product.qty': ['Quantity', 'मात्रा'],
  'product.unavailable': ['Currently unavailable', 'अभी उपलब्ध नहीं'],
  'product.details': ['Product details', 'उत्पाद की जानकारी'],
  'product.videos': ['Videos', 'वीडियो'],
  'product.whatsapp': ['Ask about this product on WhatsApp', 'इस उत्पाद के बारे में व्हाट्सऐप पर पूछें'],
  'product.related': ['More products', 'और उत्पाद'],
  'product.viewcart': ['View cart', 'कार्ट देखें'],

  'cart.title': ['Your cart', 'आपका कार्ट'],
  'cart.empty': ['Your cart is empty.', 'आपका कार्ट खाली है।'],
  'cart.continue': ['Continue shopping', 'खरीदारी जारी रखें'],
  'cart.item': ['Item', 'उत्पाद'],
  'cart.price': ['Price', 'मूल्य'],
  'cart.total': ['Total', 'कुल'],
  'cart.subtotal': ['Subtotal', 'उप-योग'],
  'cart.shipping': ['Delivery', 'डिलीवरी'],
  'cart.free': ['Free', 'मुफ़्त'],
  'cart.remove': ['Remove', 'हटाएँ'],
  'cart.checkout': ['Proceed to checkout', 'चेकआउट करें'],
  'cart.loading': ['Loading…', 'लोड हो रहा है…'],

  'checkout.title': ['Checkout', 'चेकआउट'],
  'checkout.contact': ['Your details', 'आपका विवरण'],
  'checkout.address': ['Delivery address', 'डिलीवरी का पता'],
  'checkout.name': ['Full name', 'पूरा नाम'],
  'checkout.mobile': ['Mobile number (10 digits)', 'मोबाइल नंबर (10 अंक)'],
  'checkout.email': ['Email (optional)', 'ईमेल (वैकल्पिक)'],
  'checkout.address1': ['House / street / village', 'मकान / गली / गाँव'],
  'checkout.address2': ['Landmark, post office, tehsil (optional)', 'लैंडमार्क, डाकघर, तहसील (वैकल्पिक)'],
  'checkout.city': ['City / district', 'शहर / ज़िला'],
  'checkout.state': ['State', 'राज्य'],
  'checkout.pincode': ['PIN code', 'पिन कोड'],
  'checkout.notes': ['Order notes (optional)', 'ऑर्डर नोट (वैकल्पिक)'],
  'checkout.choose': ['Choose state', 'राज्य चुनें'],
  'checkout.summary': ['Order summary', 'ऑर्डर का सारांश'],
  'checkout.pay': ['Pay securely with {gateway}', '{gateway} से सुरक्षित भुगतान करें'],
  'checkout.paying': ['Opening {gateway}…', '{gateway} खुल रहा है…'],
  'checkout.secure': ['Payments are processed by {gateway}. UPI, debit and credit cards, and net banking are accepted. We never see your card or UPI PIN.', 'भुगतान {gateway} द्वारा प्रोसेस किया जाता है। UPI, डेबिट/क्रेडिट कार्ड और नेट बैंकिंग स्वीकार्य हैं। आपका कार्ड या UPI पिन हमें कभी नहीं दिखता।'],
  'checkout.agree': ['By paying you agree to our Terms, Refund Policy and Shipping Policy.', 'भुगतान करके आप हमारी शर्तों, रिफंड नीति और शिपिंग नीति से सहमत होते हैं।'],
  'checkout.unavailable': ['Online payment is being set up. Please order on WhatsApp for now.', 'ऑनलाइन भुगतान अभी सेट किया जा रहा है। कृपया अभी व्हाट्सऐप पर ऑर्डर करें।'],
  'checkout.testmode': ['Test mode: no real money is charged.', 'टेस्ट मोड: कोई वास्तविक पैसा नहीं कटेगा।'],
  'checkout.error': ['Something went wrong. Please try again.', 'कुछ गड़बड़ हो गई। कृपया फिर से कोशिश करें।'],

  'order.title': ['Order', 'ऑर्डर'],
  'order.paid.title': ['Payment successful', 'भुगतान सफल'],
  'order.paid.sub': ['Thank you. Your order is confirmed and will be dispatched soon.', 'धन्यवाद। आपका ऑर्डर कन्फर्म हो गया है और जल्द ही भेजा जाएगा।'],
  'order.pending.title': ['Confirming your payment…', 'आपके भुगतान की पुष्टि हो रही है…'],
  'order.pending.sub': ['This usually takes a few seconds. Please do not pay again. This page updates by itself.', 'इसमें कुछ सेकंड लगते हैं। कृपया दोबारा भुगतान न करें। यह पेज अपने आप अपडेट होगा।'],
  'order.failed.title': ['Payment not completed', 'भुगतान पूरा नहीं हुआ'],
  'order.failed.sub': ['The payment did not go through, so the order is not confirmed yet. You can try again. If money was deducted from your account, contact us with your order number.', 'भुगतान पूरा नहीं हुआ, इसलिए ऑर्डर अभी कन्फर्म नहीं है। आप फिर से कोशिश कर सकते हैं। यदि आपके खाते से पैसा कटा है तो ऑर्डर नंबर के साथ हमसे संपर्क करें।'],
  'order.unpaid.title': ['Payment pending', 'भुगतान बाकी है'],
  'order.unpaid.sub': ['This order has not been paid yet.', 'इस ऑर्डर का भुगतान अभी नहीं हुआ है।'],
  'order.cancelled.title': ['Order cancelled', 'ऑर्डर रद्द'],
  'order.retry': ['Pay now', 'अभी भुगतान करें'],
  'order.number': ['Order number', 'ऑर्डर नंबर'],
  'order.amount': ['Amount', 'राशि'],
  'order.txn': ['{gateway} transaction ID', '{gateway} ट्रांज़ैक्शन आईडी'],
  'order.mode': ['Paid by', 'भुगतान का तरीका'],
  'order.date': ['Date', 'तारीख'],
  'order.items': ['Items', 'उत्पाद'],
  'order.shipto': ['Deliver to', 'डिलीवरी पता'],
  'order.fulfilment': ['Delivery status', 'डिलीवरी की स्थिति'],
  'order.tracking': ['Tracking', 'ट्रैकिंग'],
  'order.whatsapp': ['Share order on WhatsApp', 'व्हाट्सऐप पर ऑर्डर भेजें'],
  'order.help': ['Need help? Call or WhatsApp', 'मदद चाहिए? कॉल या व्हाट्सऐप करें'],
  'order.save': ['Save this page link to check your order later.', 'बाद में ऑर्डर देखने के लिए इस पेज का लिंक सेव कर लें।'],

  'pay.method': ['How would you like to pay?', 'आप भुगतान कैसे करना चाहेंगे?'],
  'pay.phonepe': ['{gateway}: UPI, cards, net banking', '{gateway}: UPI, कार्ड, नेट बैंकिंग'],
  'pay.phonepe.sub': ['Instant confirmation', 'तुरंत कन्फर्मेशन'],
  'pay.upiqr': ['Scan UPI QR code', 'UPI QR कोड स्कैन करें'],
  'pay.upiqr.sub': ['Pay from any UPI app; confirmed by our team', 'किसी भी UPI ऐप से भुगतान करें; हमारी टीम पुष्टि करेगी'],
  'pay.placeorder': ['Place order and show QR', 'ऑर्डर करें और QR दिखाएँ'],
  'upi.title': ['Pay by UPI QR', 'UPI QR से भुगतान करें'],
  'upi.scan': ['Scan this code in any UPI app (PhonePe, Google Pay, Paytm, BHIM). The amount and order number are filled in for you.', 'किसी भी UPI ऐप (PhonePe, Google Pay, Paytm, BHIM) से यह कोड स्कैन करें। राशि और ऑर्डर नंबर अपने आप भर जाएँगे।'],
  'upi.id': ['UPI ID', 'UPI आईडी'],
  'upi.payee': ['Payee name', 'प्राप्तकर्ता का नाम'],
  'upi.open': ['Open UPI app', 'UPI ऐप खोलें'],
  'upi.after': ['After paying, enter the UPI reference number (UTR) shown in your app so we can match your payment.', 'भुगतान के बाद अपने ऐप में दिखा UPI रेफरेंस नंबर (UTR) यहाँ भरें ताकि हम आपका भुगतान मिला सकें।'],
  'upi.utr': ['UPI reference number (UTR)', 'UPI रेफरेंस नंबर (UTR)'],
  'upi.submit': ['I have paid', 'मैंने भुगतान कर दिया है'],
  'upi.bad': ['Please enter the reference number exactly as shown in your UPI app (usually 12 digits).', 'कृपया रेफरेंस नंबर वैसा ही भरें जैसा आपके UPI ऐप में दिख रहा है (आमतौर पर 12 अंक)।'],
  'upi.orwhatsapp': ['Or send the payment screenshot with your order number on WhatsApp', 'या भुगतान का स्क्रीनशॉट ऑर्डर नंबर के साथ व्हाट्सऐप पर भेजें'],
  'order.verifying.title': ['We are verifying your UPI payment', 'हम आपके UPI भुगतान की पुष्टि कर रहे हैं'],
  'order.verifying.sub': ['Thank you. Our team checks UPI payments during working hours and will confirm your order on this page and on WhatsApp.', 'धन्यवाद। हमारी टीम कार्य समय में UPI भुगतान जाँचती है और इसी पेज तथा व्हाट्सऐप पर आपका ऑर्डर कन्फर्म करेगी।'],
  'order.yourref': ['Your UPI reference', 'आपका UPI रेफरेंस'],
  'order.payoptions': ['Choose a way to pay', 'भुगतान का तरीका चुनें'],

  'contact.title': ['Contact us', 'संपर्क करें'],
  'contact.sub': ['Reach out for assistance with your farming product needs.', 'खेती के उत्पादों से जुड़ी किसी भी सहायता के लिए संपर्क करें।'],
  'contact.name': ['Your name', 'आपका नाम'],
  'contact.phone': ['Your phone number', 'आपका फ़ोन नंबर'],
  'contact.email': ['Your email (optional)', 'आपका ईमेल (वैकल्पिक)'],
  'contact.message': ['Your message', 'आपका संदेश'],
  'contact.send': ['Submit your enquiry', 'पूछताछ भेजें'],
  'contact.thanks': ['Thank you. We have received your enquiry and will contact you soon.', 'धन्यवाद। आपकी पूछताछ हमें मिल गई है, हम जल्द संपर्क करेंगे।'],
  'contact.invalid': ['Please enter your name, a valid 10 digit phone number and a message.', 'कृपया अपना नाम, सही 10 अंकों का फ़ोन नंबर और संदेश भरें।'],
  'contact.address': ['Address', 'पता'],
  'contact.callwa': ['Call / WhatsApp', 'कॉल / व्हाट्सऐप'],

  'footer.about': ['Empowering farmers through accessible organic farming mother cultures which can be mass multiplied by farmers themselves.', 'किसानों को ऐसे जैविक मदर कल्चर उपलब्ध कराना जिन्हें वे स्वयं बड़ी मात्रा में तैयार कर सकें।'],
  'footer.support': ['Support', 'सहायता'],
  'footer.policies': ['Policies', 'नीतियाँ'],
  'footer.explore': ['Explore', 'देखें'],
  'footer.rights': ['All rights reserved.', 'सर्वाधिकार सुरक्षित।'],
  'common.whatsapp': ['WhatsApp', 'व्हाट्सऐप'],
  'common.call': ['Call', 'कॉल करें'],
  'common.close': ['Close', 'बंद करें'],
  'common.notfound': ['Page not found', 'पेज नहीं मिला'],
  'common.notfound.sub': ['The page you are looking for does not exist or has moved.', 'आप जो पेज ढूँढ रहे हैं वह मौजूद नहीं है या हट गया है।'],
  'common.gohome': ['Go to home page', 'होम पेज पर जाएँ'],

  'chat.open': ['Ask a question', 'सवाल पूछें'],
  'chat.title': ['DKC Assistant', 'DKC सहायक'],
  'chat.sub': ['Products, how to use them, payment and delivery', 'उत्पाद, उपयोग विधि, भुगतान और डिलीवरी'],
  'chat.welcome': ['Namaste! Ask me about our mother cultures, how to use them, prices, payment or delivery.', 'नमस्ते! हमारे मदर कल्चर, उनके उपयोग, कीमत, भुगतान या डिलीवरी के बारे में पूछें।'],
  'chat.placeholder': ['Type your question', 'अपना सवाल लिखें'],
  'chat.send': ['Send', 'भेजें'],
  'chat.thinking': ['Finding the answer…', 'जवाब ढूँढ रहा हूँ…'],
  'chat.error': ['Sorry, I could not answer right now. Please call or WhatsApp us.', 'क्षमा करें, अभी जवाब नहीं दे सका। कृपया हमें कॉल या व्हाट्सऐप करें।'],
  'chat.busy': ['Many people are asking right now. Please try again in a minute, or WhatsApp us.', 'अभी बहुत लोग पूछ रहे हैं। एक मिनट बाद फिर कोशिश करें, या हमें व्हाट्सऐप करें।'],
  'chat.note': ['Automatic answers from our product information. For advice on your own crop, please confirm with our team. Do not type payment details here.', 'ये जवाब हमारी उत्पाद जानकारी से अपने आप बनते हैं। अपनी फसल की सलाह के लिए हमारी टीम से पुष्टि करें। यहाँ भुगतान की जानकारी न लिखें।'],
  'chat.more': ['Read more', 'और पढ़ें'],
  'chat.clear': ['Start again', 'नई बातचीत'],
  'chat.q1': ['Which product should I use for paddy?', 'धान के लिए कौन सा उत्पाद लूँ?'],
  'chat.q2': ['How do I prepare and use OWDC?', 'OWDC कैसे तैयार और उपयोग करें?'],
  'chat.q3': ['How can I pay and when will it be delivered?', 'भुगतान कैसे करें और डिलीवरी कब होगी?'],

  'fulfil.NEW': ['Order received', 'ऑर्डर प्राप्त'],
  'fulfil.PACKED': ['Packed', 'पैक हो गया'],
  'fulfil.SHIPPED': ['Shipped', 'भेज दिया गया'],
  'fulfil.DELIVERED': ['Delivered', 'डिलीवर हो गया'],
};

const locales = {
  mr: require('./locales/mr'),
  gu: require('./locales/gu'),
  bn: require('./locales/bn'),
  ta: require('./locales/ta'),
  kn: require('./locales/kn'),
};

function isLang(code) {
  return LANG_CODES.includes(code);
}

// vars fills placeholders: {gateway} is the online payment provider in use.
function translator(lang, vars) {
  const extra = locales[lang];
  const idx = lang === 'hi' ? 1 : 0;
  return function t(key, more) {
    const s = strings[key];
    const text = (extra && extra[key]) || (s ? s[idx] || s[0] : key);
    return fill(text, Object.assign({}, vars, more));
  };
}

function fill(text, vars) {
  return text.replace(/\{(\w+)\}/g, (m, name) => (vars[name] == null ? m : vars[name]));
}

// Subset of strings the browser scripts need.
function clientStrings(lang, vars) {
  const t = translator(lang, vars);
  const keys = ['product.added', 'product.viewcart', 'cart.empty', 'cart.continue', 'cart.item', 'cart.price', 'cart.total', 'cart.subtotal',
    'cart.shipping', 'cart.free', 'cart.remove', 'cart.checkout', 'cart.loading', 'product.qty', 'checkout.pay', 'checkout.paying',
    'checkout.error', 'common.close', 'shop.none', 'order.retry', 'pay.placeorder', 'checkout.unavailable',
    'chat.thinking', 'chat.error', 'chat.busy', 'chat.more', 'chat.welcome'];
  const out = {};
  for (const k of keys) out[k] = t(k);
  return out;
}

module.exports = { translator, fill, clientStrings, strings, locales, LANGS, LANG_CODES, LANG_PREFIX, isLang };
