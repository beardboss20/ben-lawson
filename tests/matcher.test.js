'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createMatcher, splitRequirements, extractYears } = require('../matcher.js');

const read = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', n + '.json'), 'utf8'));
const data = { skills: read('skills'), titles: read('titles'), gaps: read('gaps') };
const m = createMatcher(data);
const one = (q) => m.check(q).items[0];

// --- data integrity ---
test('every skill has evidence, synonyms, a valid category and honest years', () => {
  const cats = new Set(data.skills.categories.map((c) => c.id));
  const ids = new Set();
  for (const s of data.skills.skills) {
    assert.ok(!ids.has(s.id), 'duplicate id ' + s.id); ids.add(s.id);
    assert.ok(cats.has(s.category), s.id + ' category');
    assert.ok(s.evidence.length >= 1, s.id + ' evidence');
    assert.ok(s.synonyms.length >= 1, s.id + ' synonyms');
    for (const e of s.evidence) assert.ok(['resume', 'confirmed'].includes(e.source), s.id + ' source');
    assert.ok(s.years === null || typeof s.years === 'number');
  }
  for (const t of data.titles.titles) for (const id of t.core) assert.ok(ids.has(id), t.id + ' -> ' + id);
});

test('no claim of 8+ years or a capitalized program name anywhere in the data', () => {
  const profile = read('profile'); delete profile.examples; // examples are recruiter-style queries, not claims
  const blob = JSON.stringify(data) + JSON.stringify(profile);
  assert.ok(!/\b(8|eight)\s*\+?\s*(plus\s*)?years/i.test(blob.replace(/Asked for/g, '')));
  assert.ok(!/Leadership Development Program/.test(blob), 'program name must stay lowercase');
  assert.ok(!/\bAgile (leadership|program)/i.test(blob));
});

const YEARS_IN_SUGGESTION = /\b(?:\d+\+?|(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)(?:\s+plus)?)\s+years?\b/i;

test('example searches have no years counts and each one is a full YES', () => {
  const examples = read('profile').examples;
  assert.equal(examples.length, 4);
  for (const q of examples) {
    assert.ok(!YEARS_IN_SUGGESTION.test(q), 'example should not suggest a years count: ' + q);
    const r = m.check(q);
    assert.equal(r.partial, 0, q + ' should not be YES, BUT: ' + r.summary);
    assert.equal(r.yes, r.total, q + ' -> ' + r.summary);
    assert.ok(r.items.every((i) => i.verdict === 'yes' && i.headline === 'YES'), q);
  }
});

// --- parsing ---
test('splits commas, new lines and bullets, but not commas inside parentheses', () => {
  assert.deepEqual(splitRequirements('HRIS, Power BI\n- change management\n\u2022 L&D (training, learning)'), ['HRIS', 'Power BI', 'change management', 'L&D (training, learning)']);
});
test('parses years in digits and words', () => {
  assert.equal(extractYears('8+ years HR').years, 8);
  assert.equal(extractYears('seven plus years of HR').years, 7);
  assert.equal(extractYears('5-7 yrs L&D').years, 5);
});

// --- ~15+ sample queries, including the tricky ones ---
const yes = (q) => test('YES: ' + q, () => { const r = one(q); assert.equal(r.verdict, 'yes', q + ' -> ' + r.note); assert.ok(r.headline === 'YES'); assert.ok(r.evidence.length >= 1, 'has proof'); });
const no = (q, re) => test('NOT YET: ' + q, () => { const r = one(q); assert.equal(r.verdict, 'no', q); assert.equal(r.headline, 'NOT YET'); if (re) assert.match(r.note, re); assert.ok(r.note.length > 10, 'has a note'); });

yes('HRIS');                      // synonym: Workday, people systems
yes('Workday');
yes('people systems');
yes('L&D');
yes('learning programs');         // L&D synonym
yes('instructional design');
yes('Articulate 360');
yes('change management');
yes('Power BI dashboards');
yes('generative AI');
yes('ERG leadership');
yes('OFAC sanctions');
yes('exit survey');
yes('5 years of L&D experience');  // 5 <= 7+
yes('seven plus years');
yes('L&D Specialist');            // fully covered title
yes('AI workshops');              // skill, not the AI Enablement Lead title
yes('instructional design');
no('8+ years HR', /8\+ years.*seven plus years/);   // tricky: years above seven plus
no('10 years of L&D', /10\+ years/);
yes('LMS admin');                 // confirmed by Ben
yes('LMS administrator');
yes('Cornerstone');
yes('course uploads and enrollments');
yes('learning platform admin');
yes('prompt engineering');        // confirmed by Ben
yes('prompting');
yes('LLM prompts');
yes('generative AI prompts');
yes('3 years of LMS administration experience'.replace('3 years of ', ''));
no('HRIS admin', /HRIS/);          // tricky: HRIS yes, HRIS admin still NOT YET
no('Workday HCM', /HRIS|HCM/);
no('SQL', /SQL/);
no('SHRM-CP', /SHRM|ATD/);
no('HR Business Partner', /Not yet/);        // generalist role: gaps listed
no('Director of Learning', /director/);
no('VP of People', /director level or above/);
no('Salesforce admin');
no('3 years Power BI', /doesn.t say how many years/);
no('5 years of generative AI', /about 2 years/);

test('HRIS result is honest about scope and does not contradict LMS admin', () => {
  const r = one('HRIS');
  const caveat = r.evidence.map((e) => e.caveat).filter(Boolean).join(' ');
  assert.match(caveat, /Core HRIS or HCM administration isn.t claimed/);
  assert.ok(!/doesn.t claim (LMS|HRIS administration)/i.test(caveat));
});
test('LMS admin and prompt engineering are YES with a Confirmed by Ben line plus related resume proof', () => {
  const lms = one('LMS admin');
  assert.ok(lms.evidence.some((e) => e.source === 'confirmed'));
  assert.ok(lms.evidence.some((e) => e.source === 'resume' && /Workday Learning & Cornerstone/.test(e.text)));
  const pe = one('prompt engineering');
  assert.ok(pe.evidence.some((e) => e.source === 'confirmed'));
  assert.ok(pe.evidence.some((e) => e.source === 'resume' && /Grok/.test(e.text)));
});
test('LMS admin and prompt engineering are no longer listed as gaps', () => {
  const blob = JSON.stringify(data.gaps).toLowerCase();
  assert.ok(!/lms admin/.test(blob) && !/prompt engineering/.test(blob));
});
test('LMS admin with years but no stated years is NOT YET, with the honest note', () => {
  assert.match(one('5 years LMS admin').note, /doesn.t say how many years/);
});
test('HRIS administration is a NOT YET even though HRIS matches', () => {
  assert.equal(one('HRIS administration').verdict, 'no');
});
test('Workday Learning is YES; leading a Workday Learning rollout is NOT YET', () => {
  const yes = one('Workday Learning');
  assert.equal(yes.verdict, 'yes');
  const caveat = yes.evidence.map((e) => e.caveat).filter(Boolean).join(' ');
  assert.match(caveat, /did not lead Workday Learning rollouts/);
  for (const q of ['Workday Learning rollout', 'Workday rollout', 'enterprise learning platform rollout']) {
    const r = one(q);
    assert.equal(r.verdict, 'no', q + ' -> ' + r.note);
    assert.equal(r.headline, 'NOT YET');
    assert.match(r.note, /did not lead Workday Learning rollouts/);
  }
});
test('Jira is NOT YET; Agile, user stories, and Kanban stay YES', () => {
  const r = one('Jira');
  assert.equal(r.verdict, 'no');
  assert.equal(r.headline, 'NOT YET');
  assert.match(r.note, /Jira isn't listed on Ben's resume/);
  assert.equal(one('Agile').verdict, 'yes');
  assert.equal(one('user stories').verdict, 'yes');
  assert.equal(one('Kanban').verdict, 'yes');
});
test('Medallia, Panopto, and vendor management are YES from the resume', () => {
  for (const q of ['Medallia', 'Panopto', 'vendor management']) {
    const r = one(q);
    assert.equal(r.verdict, 'yes', q + ' -> ' + r.note);
    assert.ok(r.evidence.some((e) => e.source === 'resume'), q);
  }
});
test('summary line counts matches', () => {
  const r = m.check('HRIS, L&D, SQL, 8+ years HR, change management, LMS admin, Power BI, AI enablement');
  assert.equal(r.total, 8);
  assert.equal(r.yes, 6);
  assert.equal(r.partial, 0);
  assert.equal(r.summary, '6 of 8 matched');
  assert.equal(r.overall, 'no');
});
test('empty input gives no results; long input is capped', () => {
  assert.equal(m.check('   ').total, 0);
  assert.ok(m.check(Array.from({ length: 80 }, (_, i) => 'item ' + i).join(', ')).total <= 30);
});
test('title with years above 7 is NOT YET', () => {
  assert.equal(one('10+ years L&D Manager').verdict, 'no');
});
test('qualification search and category filter', () => {
  assert.ok(m.searchSkills('power bi').some((s) => s.id === 'power-bi'));
  assert.ok(m.searchSkills('', 'risk').every((s) => s.category === 'risk'));
  assert.equal(m.searchSkills('zzzzqqq').length, 0);
});

// --- Airbus learning operations bullet (resume change, Nov 2026) ---
const AIRBUS_OPS = "Defined Airbus's US learning operations framework as part of a three-person SME team, setting standards for learning intake, needs assessment, assignment governance, annual calendars, and SCORM content structure.";
const OPS_SKILLS = ['learning-ops', 'learning-ops-framework', 'learning-intake', 'needs-assessment', 'assignment-governance', 'learning-calendar', 'scorm', 'sme'];

test('Airbus ops bullet: exact text on the site and no leftover "founding members" wording anywhere', () => {
  const profile = read('profile');
  const airbus = profile.experience.find((e) => /Airbus/.test(e.org));
  assert.ok(airbus.bullets.includes(AIRBUS_OPS));
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('<li>' + AIRBUS_OPS + '</li>'), "'Airbus's' must appear exactly as written");
  assert.ok(!/founding members|org-wide standards|enterprise learning operations|request and approval rights/i.test(html));
});

test('Airbus ops bullet: every new skill quotes it as resume evidence', () => {
  for (const id of OPS_SKILLS) {
    const s = data.skills.skills.find((x) => x.id === id);
    assert.ok(s, id + ' exists');
    assert.ok(s.evidence.some((e) => e.source === 'resume' && e.text === AIRBUS_OPS), id + ' quotes the bullet');
  }
});

test('Airbus ops bullet: SCORM, needs assessment, learning operations (and friends) are YES', () => {
  for (const q of ['SCORM', 'needs assessment', 'learning operations', 'learning ops', 'L&D operations', 'learning operations framework', 'learning governance', 'learning standards',
    'learning intake', 'intake process', 'training request intake', 'TNA', 'training needs analysis', 'needs analysis', 'assignment governance', 'training assignment governance', 'LMS assignment rules',
    'annual learning calendar', 'training calendar', 'learning calendar planning', 'SCORM content', 'e-learning standards', 'content structure', 'SME', 'subject matter expert']) {
    assert.equal(one(q).verdict, 'yes', q);
  }
});

test('Airbus ops bullet: titles. Specialist is YES; Manager is YES, BUT with the direct-reports note; Director stays NOT YET', () => {
  assert.equal(one('Learning Operations Specialist').verdict, 'yes');
  const mgr = one('L&D Operations Manager');
  assert.equal(mgr.verdict, 'partial');
  assert.equal(mgr.headline, 'YES, BUT');
  assert.match(mgr.note, /Yes, but not yet: Managing direct reports/);
  assert.equal(one('Learning Operations Manager').verdict, 'partial');
  assert.equal(one('Director of Learning Operations').verdict, 'no');
});

test('Airbus ops bullet: no overclaiming. Authoring SCORM or other tools stays NOT YET, and the SCORM caveat is honest', () => {
  assert.equal(one('author SCORM courses in Storyline').verdict, 'no');
  assert.equal(one('Storyline').verdict, 'no');
  const scorm = data.skills.skills.find((s) => s.id === 'scorm');
  assert.match(scorm.caveat, /does not say he authored SCORM courses/);
  assert.ok(!/authored|built SCORM|SCORM courses (in|with)/i.test(JSON.stringify(scorm.evidence)));
  const gapIds = new Set(data.gaps.gaps.map((g) => g.id));
  for (const id of ['scorm', 'needs-assessment', 'learning-ops']) assert.ok(!gapIds.has(id), id + ' must not be listed as a gap');
});

// --- Recruiter search synonyms (Nov 2026; engagement survey analysis confirmed by Ben) ---
yes('xAI');
yes('RLHF');
yes('reinforcement learning from human feedback');
yes('human-in-the-loop');
yes('HITL');
yes('annotation');
yes('data annotation');
yes('RLHF Specialist');
yes('Aerospace');
yes('exit interviews');
yes('qualitative analysis');
yes('quantitative analysis');
yes('sentiment analysis');
yes('data storytelling');
yes('KPI tracking');
yes('reskilling');
yes('workforce development specialist');
yes('workforce development partner');
yes('workforce development');
yes('Employee engagement');
yes('engagement survey');
yes('employee engagement survey');
yes('employee engagement survey analysis');
yes('biannual engagement survey');
yes('bi-annual engagement survey');
no('ADDIE');
no('red-teaming');
no('SAM');
no('defense');
no('talent acquisition', /talent acquisition|Recruiting/);
yes('responsible AI');
yes('AI guidelines');
yes('AI enablement');
no('AI governance', /team-level AI guidance|enterprise AI governance/);

test('xAI / RLHF searches show Grok training evidence', () => {
  for (const q of ['xAI', 'RLHF', 'human-in-the-loop', 'HITL', 'data annotation']) {
    const r = one(q);
    assert.equal(r.verdict, 'yes', q);
    assert.ok(r.matchedSkills.includes('ai-evaluation'), q + ' -> ' + r.matchedSkills);
    assert.ok(r.evidence.some((e) => /Grok/.test(e.text)), q + ' should quote Grok training');
  }
  const title = one('RLHF Specialist');
  assert.equal(title.verdict, 'yes');
  assert.ok(title.breakdown || title.matchedSkills.includes('ai-evaluation'));
});

test('aerospace matches HR experience via Airbus, and defense stays unmatched', () => {
  const r = one('aerospace');
  assert.equal(r.verdict, 'yes');
  assert.ok(r.matchedSkills.includes('hr-experience'));
  assert.ok(r.evidence.some((e) => /Airbus/.test(e.text)));
  assert.equal(one('defense').verdict, 'no');
  assert.equal(one('Defense').verdict, 'no');
});

test('engagement survey searches match the engagement skill with confirmed-by-Ben evidence, not just generic survey design', () => {
  for (const q of ['Employee engagement', 'engagement survey', 'employee engagement survey', 'employee engagement survey analysis', 'biannual engagement survey', 'bi-annual engagement survey', 'bi annual engagement survey']) {
    const r = one(q);
    assert.equal(r.verdict, 'yes', q);
    assert.ok(r.matchedSkills.includes('engagement-survey'), q + ' -> ' + r.matchedSkills);
  }
  const r = one('Employee engagement');
  assert.ok(r.evidence.some((e) => e.source === 'confirmed' && e.text === 'Analyzed the bi-annual employee engagement survey at Bank of the West.'));
  const skill = data.skills.skills.find((s) => s.id === 'engagement-survey');
  assert.ok(skill);
  assert.equal(skill.category, 'analytics');
  assert.ok(skill.evidence.every((e) => e.source === 'confirmed'));
  assert.ok(!skill.evidence.some((e) => e.source === 'resume'));
});

// --- Turnover modeling is a gap; Gemini Enterprise rollout is YES, department-scoped (Nov 2026) ---
yes('turnover');
yes('turnover reduction');
yes('retention');
yes('attrition');
no('turnover modeling', /predictive turnover models/);
no('turnover model', /predictive turnover models/);
no('turnover modelling', /predictive turnover models/);
no('attrition modeling', /predictive turnover models/);
no('predictive attrition', /predictive turnover models/);
yes('Gemini Enterprise');
yes('Gemini Enterprise rollout');

test('turnover and retention stay YES, but predictive modeling phrases are NOT YET with the honest note', () => {
  for (const q of ['turnover', 'turnover reduction', 'retention', 'employee retention']) {
    assert.equal(one(q).verdict, 'yes', q);
    assert.ok(one(q).matchedSkills.includes('retention-turnover'), q);
  }
  for (const q of ['turnover modeling', 'turnover model', 'attrition modeling', 'predictive attrition']) {
    const r = one(q);
    assert.equal(r.verdict, 'no', q);
    assert.equal(r.headline, 'NOT YET');
    assert.match(r.note, /hasn't built predictive turnover models/);
    assert.match(r.note, /contributed to turnover reduction/);
  }
  const gap = data.gaps.gaps.find((g) => g.id === 'turnover-modeling');
  assert.ok(gap);
  assert.ok(!/entire org|company-wide|org-wide/.test(gap.note));
});

test('Gemini Enterprise is YES with department-scoped resume evidence, not an org-wide claim', () => {
  for (const q of ['Gemini Enterprise', 'Gemini Enterprise rollout']) {
    const r = one(q);
    assert.equal(r.verdict, 'yes', q);
    assert.ok(r.matchedSkills.includes('ai-enablement'), q + ' -> ' + r.matchedSkills);
    assert.ok(r.evidence.some((e) => e.source === 'resume' && /help the department adopt Gemini Enterprise/.test(e.text)), q);
    assert.ok(!r.evidence.some((e) => /entire org|company-wide|org-wide|whole (company|organization|org)/i.test(e.text)), q);
  }
  const skill = data.skills.skills.find((s) => s.id === 'ai-enablement');
  assert.ok(skill.synonyms.includes('gemini enterprise') && skill.synonyms.includes('gemini enterprise rollout'));
  assert.ok(!skill.evidence.some((e) => /entire org|company-wide|org-wide|whole (company|organization|org)/i.test(e.text)));
  assert.equal(one('Gemini').verdict, 'yes');
});

// --- Plain "analytics" and related people-analytics synonyms (Nov 2026) ---
yes('analytics');
yes('data analytics');
yes('hr analytics');
yes('data analysis');
yes('analytical skills');
yes('reporting and analytics');
no('predictive analytics', /predictive analytics|statistical modeling/);
no('web analytics', /domain-specific analytics|people analytics/);
no('marketing analytics', /domain-specific analytics|people analytics/);
yes('learning analytics');
yes('training analytics');
yes('learning measurement');
yes('survey analytics');

test('plain analytics is people analytics YES, with Power BI and survey evidence, and domain analytics stay NOT YET', () => {
  for (const q of ['analytics', 'Analytics', 'data analytics', 'analytical skills', 'reporting and analytics', 'survey analytics', 'hr analytics', 'workforce analytics', 'retention analytics']) {
    const r = one(q);
    assert.equal(r.verdict, 'yes', q);
    assert.ok(r.matchedSkills.includes('people-analytics'), q + ' -> ' + r.matchedSkills);
  }
  const r = one('analytics');
  assert.ok(r.evidence.some((e) => /Employee Listening & Retention Insights/.test(e.text) || /Power BI retention dashboards/.test(e.text) || /branch-manager training/.test(e.text)));
  const da = one('data analysis');
  assert.equal(da.verdict, 'yes');
  assert.ok(da.matchedSkills.includes('people-analytics'), 'data analysis -> ' + da.matchedSkills);
  for (const q of ['predictive analytics', 'turnover modeling', 'web analytics', 'marketing analytics', 'business analytics', 'product analytics', 'customer analytics', 'digital analytics', 'finance analytics', 'financial analytics', 'advanced analytics', 'self-service analytics', 'sales analytics', 'supply chain analytics', 'operations analytics', 'risk analytics', 'healthcare analytics', 'social media analytics', 'google analytics']) {
    assert.equal(one(q).verdict, 'no', q + ' should stay NOT YET, got ' + one(q).note);
  }
  assert.equal(one('turnover').verdict, 'yes');
  assert.equal(one('HR analytics').verdict, 'yes');
  const paTitle = one('people analytics');
  assert.equal(paTitle.verdict, 'partial');
  assert.equal(paTitle.headline, 'YES, BUT');
});

test('learning analytics and training analytics are YES on evaluating learning impact, not the domain-analytics gap', () => {
  for (const q of ['learning analytics', 'training analytics', 'learning measurement']) {
    const r = one(q);
    assert.equal(r.verdict, 'yes', q);
    assert.ok(r.matchedSkills.includes('learning-evaluation'), q + ' -> ' + r.matchedSkills);
    assert.ok(r.evidence.some((e) => /Evaluating Learning Impact/.test(e.text)), q);
  }
  const gap = data.gaps.gaps.find((g) => g.id === 'other-analytics');
  assert.ok(gap);
  assert.ok(!gap.synonyms.includes('learning analytics'));
  assert.ok(!gap.synonyms.includes('training analytics'));
});

// --- Title-only YES, BUT (partial) status (Nov 2026) ---
test('L&D Manager is YES, BUT: passes the threshold but is missing direct reports', () => {
  const r = one('L&D Manager');
  assert.equal(r.verdict, 'partial');
  assert.equal(r.headline, 'YES, BUT');
  assert.match(r.note, /^Yes, but not yet: Managing direct reports\./);
  assert.match(r.note, /Ben covers 11 of 12 areas this role usually needs/);
  assert.match(r.note, /specialist and product owner/);
  assert.ok(r.evidence.length >= 1);
});

test('a fully covered title is solid YES, and a below-threshold title stays NOT YET', () => {
  const yesTitle = one('L&D Specialist');
  assert.equal(yesTitle.verdict, 'yes');
  assert.equal(yesTitle.headline, 'YES');
  assert.match(yesTitle.note, /Ben covers 9 of 9 areas this role usually needs/);
  assert.ok(!/Yes, but not yet/.test(yesTitle.note));
  const noTitle = one('HR Business Partner');
  assert.equal(noTitle.verdict, 'no');
  assert.equal(noTitle.headline, 'NOT YET');
  assert.match(noTitle.note, /Ben covers 8 of 11 areas this role usually needs/);
  assert.ok(!/^Yes, but not yet/.test(noTitle.note));
});

test('single skills stay binary YES or NOT YET, never YES, BUT', () => {
  assert.equal(one('HRIS').verdict, 'yes');
  assert.equal(one('AI workshops').verdict, 'yes');
  assert.equal(one('SQL').verdict, 'no');
  assert.equal(one('analytics').verdict, 'yes');
  assert.notEqual(one('HRIS').verdict, 'partial');
  assert.notEqual(one('SQL').verdict, 'partial');
});

test('a list of only YES, BUT titles gets a striped overall summary, and mixed lists stay honest', () => {
  const allPartial = m.check('L&D Manager');
  assert.equal(allPartial.yes, 0);
  assert.equal(allPartial.partial, 1);
  assert.equal(allPartial.overall, 'partial');
  assert.equal(allPartial.summary, '1 of 1 matched, 1 with gap');
  assert.match(allPartial.tone, /gap noted below/);
  const mixed = m.check('L&D Specialist, L&D Manager');
  assert.equal(mixed.yes, 1);
  assert.equal(mixed.partial, 1);
  assert.equal(mixed.overall, 'partial');
  assert.equal(mixed.summary, '2 of 2 matched, 1 with gap');
  const withNo = m.check('L&D Manager, SQL');
  assert.equal(withNo.partial, 1);
  assert.equal(withNo.overall, 'no');
  assert.match(withNo.summary, /2 of 2 matched, 1 with gap|1 of 2 matched, 1 with gap/);
  // SQL is no, L&D Manager is partial: matched = 1 of 2
  assert.equal(withNo.summary, '1 of 2 matched, 1 with gap');
  assert.equal(withNo.tone.startsWith('A strong start'), true);
});

// --- Responsible AI use and team guidelines (confirmed by Ben, Nov 2026) ---
test('responsible AI and team AI guidelines are YES with confirmed team-level evidence', () => {
  for (const q of ['responsible AI', 'responsible AI use', 'AI guidelines', 'AI usage guidelines', 'AI use policy', 'safe AI use', 'data privacy in AI', 'AI best practices']) {
    const r = one(q);
    assert.equal(r.verdict, 'yes', q + ' -> ' + r.note);
    assert.equal(r.headline, 'YES');
    assert.ok(r.matchedSkills.includes('responsible-ai'), q + ' -> ' + r.matchedSkills);
    assert.ok(r.evidence.some((e) => e.source === 'confirmed' && /AI usage guidance for his team/.test(e.text)), q);
  }
  const r = one('responsible AI');
  assert.ok(r.evidence.some((e) => e.source === 'confirmed' && /AI tool discussions at xAI/.test(e.text)));
  assert.ok(r.evidence.some((e) => e.source === 'resume' && /project guidelines and documentation/.test(e.text)));
  const gap = data.gaps.gaps.find((g) => g.id === 'ai-governance');
  assert.ok(!gap.synonyms.includes('responsible ai'));
  assert.ok(gap.synonyms.includes('ai governance'));
});

test('bare AI governance stays NOT YET and points to team-level guidance; formal terms stay gaps', () => {
  for (const q of ['AI governance', 'enterprise AI governance', 'AI governance board', 'AI governance framework', 'AI policy ownership', 'EU AI Act', 'model risk management', 'AI risk assessment']) {
    const r = one(q);
    assert.equal(r.verdict, 'no', q + ' -> ' + r.headline + ' ' + r.note);
    assert.equal(r.headline, 'NOT YET');
    assert.match(r.note, /team-level AI guidance and teaches safe use/);
    assert.match(r.note, /hasn't owned enterprise AI governance or policy/);
  }
});

test('bare AI enablement is a solid skill YES; AI Enablement Lead is a solid title YES', () => {
  const skill = one('AI enablement');
  assert.equal(skill.verdict, 'yes');
  assert.equal(skill.headline, 'YES');
  assert.ok(skill.matchedSkills.includes('ai-enablement'));
  assert.ok(!skill.breakdown, 'bare AI enablement should not be scored as a title');
  const lead = one('AI Enablement Lead');
  assert.equal(lead.verdict, 'yes', lead.note);
  assert.equal(lead.headline, 'YES');
  assert.match(lead.note, /Ben covers 9 of 9 areas this role usually needs/);
  assert.ok(lead.matchedSkills.includes('responsible-ai'));
  assert.ok(!(lead.note || '').includes('Yes, but not yet'));
  const chip = m.check('AI enablement, Workflow automation, Generative AI, Facilitation');
  assert.equal(chip.yes, chip.total);
  assert.equal(chip.partial, 0);
  assert.equal(chip.overall, 'yes');
});

// --- Display capitalization (headings and labels, Nov 2026) ---
const { formatHeading } = require('../matcher.js');

test('formatHeading capitalizes the first letter and leaves the rest, acronyms, and iOS-style names alone', () => {
  assert.equal(formatHeading('change management'), 'Change management');
  assert.equal(formatHeading('analytics'), 'Analytics');
  assert.equal(formatHeading('Power BI'), 'Power BI');
  assert.equal(formatHeading('SQL'), 'SQL');
  assert.equal(formatHeading('HRIS'), 'HRIS');
  assert.equal(formatHeading('L&D'), 'L&D');
  assert.equal(formatHeading('AI enablement'), 'AI enablement');
  assert.equal(formatHeading('8+ years HR'), '8+ years HR');
  assert.equal(formatHeading('iOS'), 'iOS');
  assert.equal(formatHeading('xAI'), 'xAI');
  assert.equal(formatHeading('eBay'), 'eBay');
  assert.equal(formatHeading(''), '');
  assert.equal(formatHeading('  change management'), '  Change management');
  // matching still uses the raw input
  assert.equal(one('change management').verdict, 'yes');
  assert.equal(one('change management').input, 'change management');
});

test('every skill, title, and gap name, and every example chip term, starts with an uppercase letter or digit', () => {
  const startsOk = (s) => {
    const t = String(s).trim();
    if (!t) return false;
    const ch = t.charAt(0);
    if (/[A-Z0-9]/.test(ch)) return true;
    // iOS-style brand exception: xAI
    if (/[a-z]/.test(ch) && t.length > 1 && /[A-Z]/.test(t.charAt(1))) return true;
    return false;
  };
  for (const s of data.skills.skills) assert.ok(startsOk(s.name), 'skill ' + s.id + ': ' + s.name);
  for (const c of data.skills.categories) assert.ok(startsOk(c.name), 'category ' + c.id + ': ' + c.name);
  for (const t of data.titles.titles) assert.ok(startsOk(t.name), 'title ' + t.id + ': ' + t.name);
  for (const g of data.gaps.gaps) assert.ok(startsOk(g.name), 'gap ' + g.id + ': ' + g.name);
  const examples = read('profile').examples;
  for (const q of examples) {
    assert.ok(startsOk(q), 'chip: ' + q);
    for (const part of q.split(',').map((x) => x.trim()).filter(Boolean)) {
      assert.ok(startsOk(part), 'chip term: ' + part + ' in ' + q);
    }
  }
});
