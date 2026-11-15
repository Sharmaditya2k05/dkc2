'use strict';
// A stand-in for Groq, for trying the website assistant on your own computer
// without a Groq API key. It is not an AI: it only shows which passages of the
// site the assistant looked up for a question. It never runs as part of the
// real site.
//
//   1. npm run fake-groq
//   2. in .env:  GROQ_BASE_URL=http://localhost:4200/openai/v1
//                GROQ_API_KEY=local-fake
//   3. npm start, then open the chat box on any page.
const http = require('http');

const port = Number(process.env.FAKE_GROQ_PORT) || 4200;

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

const reply = (model, content) => ({
  id: 'fake', object: 'chat.completion', model,
  choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
});

http.createServer((req, res) => {
  if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) return send(res, 404, { error: { message: 'not found' } });
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    let body;
    try { body = JSON.parse(raw); } catch (e) { return send(res, 400, { error: { message: 'bad json' } }); }
    const messages = body.messages || [];
    const last = (messages[messages.length - 1] || {}).content || '';
    if (body.response_format && body.response_format.type === 'json_object') {
      // Search step: no translation here, the question itself is the query.
      const question = last.split('Latest message: ').pop();
      return send(res, 200, reply(body.model, JSON.stringify({ queries: [question], language: 'English' })));
    }
    const system = (messages[0] || {}).content || '';
    const titles = [];
    const re = /^\[(\d+)\] (.+)$/gm;
    let m;
    while ((m = re.exec(system))) titles.push(m[1] + '. ' + m[2]);
    const text = 'TEST REPLY (no real AI is connected).\nYou asked: ' + last + '\n' +
      (titles.length ? 'The assistant would answer from these parts of the site:\n' + titles.join('\n') : 'Nothing on the site matched this question.');
    send(res, 200, reply(body.model, text));
  });
}).listen(port, () => console.log('Fake Groq listening on http://localhost:' + port + '/openai/v1'));
