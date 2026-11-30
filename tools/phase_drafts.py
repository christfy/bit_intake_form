"""Drafts for the three phases after Intake & Review: Program Participation, Post-participation and Tracking.

Same rules as the intake drafts: every value carries a confidence (doc / guess / unknown) and the sources it came from.
Read from: the BiT Service Catalog, the W.E. Build Program Process Map and Q&A, the BIT Q&A pages (General and one per
program), the live application forms, and the BIT Metric Definitions. Where sources disagree the draft says so in a note.
Imported by build_programs.py.
"""

CONF = 'https://tulsaforyou.atlassian.net/wiki/spaces/IST/pages/'
PHASE_SOURCES = {
    'WEPM': {'title': 'W.E. Build Program Process Map', 'url': CONF + '469860364'},
    'WEQA': {'title': 'BIT Q&A - W.E. Build', 'url': CONF + '466944002'},
    'GEN':  {'title': 'BIT Q&A - General', 'url': CONF + '465731615'},
    'MET':  {'title': 'BIT - Metric Definitions (worked example)', 'url': CONF + '464617474'},
    'GAPS': {'title': '11/30: Identification of Gaps for WeBuild', 'url': CONF + '516423682'},
}


def f(v, conf='doc', src=(), note=''):
    d = {'v': v, 'conf': conf if v or conf == 'doc' else 'unknown', 'src': list(src)}
    if not v:
        d['conf'] = 'unknown'
    if note:
        d['note'] = note
    return d


def it(id, text, conf='doc', src=(), note='', **fields):
    d = {'id': id, 'text': text, 'conf': conf, 'src': list(src)}
    d.update(fields)
    if note:
        d['note'] = note
    return d


def q(id, text, why=''):
    return {'id': id, 'q': text, 'why': why}


def part(basics, acts=(), finish=(), exits=(), questions=()):
    return {'basics': basics, 'items': {'acts': list(acts), 'finish': list(finish), 'exits': list(exits)}, 'questions': list(questions)}


def post(basics, offers=(), touch=(), questions=()):
    return {'basics': basics, 'items': {'offers': list(offers), 'touch': list(touch)}, 'questions': list(questions)}


def track(basics, metrics=(), schedule=(), questions=()):
    return {'basics': basics, 'items': {'metrics': list(metrics), 'schedule': list(schedule)}, 'questions': list(questions)}


def act(id, text, kind, who, freq='', need='unknown', conf='doc', src=(), note=''):
    return it(id, text, conf, src, note, kind=kind, who=list(who), freq=freq, need=need)


def fin(id, text, effect, conf='doc', src=(), note=''):
    return it(id, text, conf, src, note, effect=effect)


def ex(id, text, kind, conf='doc', src=(), note=''):
    return it(id, text, conf, src, note, kind=kind)


def offer(id, text, kind, who=(), freq='', conf='doc', src=(), note=''):
    return it(id, text, conf, src, note, kind=kind, who=list(who), freq=freq)


def touch(id, text, freq='', conf='doc', src=(), note=''):
    return it(id, text, conf, src, note, freq=freq)


def met(id, text, defn='', target='', conf='doc', src=(), note=''):
    return it(id, text, conf, src, note, defn=defn, target=target)


def when(id, text, how='', conf='doc', src=(), note=''):
    return it(id, text, conf, src, note, how=how)


NO_ALUMNI = 'Alumni status is not defined BiT-wide yet (open decision #6). The nearest working rule: Completed or Graduated leads to alumni.'

PHASES = {}

# ---------------------------------------------------------------- W.E. Build
PHASES['we-build'] = {
    'participation': part(
        {'length': f('about three months (Sept 1 to Nov 20, 2026)', 'guess', ['FORMS', 'WEQA', 'WEPM'],
                     'The form and website say Sept 1 (or 2) to Nov 20. The process map says a 14-week schedule.'),
         'format': f('in person in Tulsa', 'doc', ['WEQA', 'FORMS']),
         'commitment': f('full time, 40 hours a week', 'doc', ['FORMS', 'WEQA']),
         'start': f('a welcome booklet, two Zoom onboarding sessions and a pre-program assessment', 'doc', ['WEPM']),
         'money': f('a $25,000 non-dilutive award, a $1,000 monthly housing stipend per team, and a care stipend', 'doc', ['SC', 'MET'],
                    'Care stipend: $2,000 childcare or health care on the current form ($1,500 on the earlier one). How many months the stipends run is not stated.')},
        acts=[
            act('p1', 'Business training and workshops, including financial models and revenue forecasts', 'workshop', ['staff'], 'on the weekly schedule', 'required', 'doc', ['SC', 'MET'],
                '270+ hours of training, coaching and mentorship combined per participant.'),
            act('p2', 'Entrepreneur-in-Residence coaching', 'coaching', ['coach'], 'counted in hours, valued at $75 an hour', 'unknown', 'doc', ['SC', 'MET']),
            act('p3', 'Networking and mentorship', 'mentoring', ['coach'], '', 'unknown', 'doc', ['MET']),
            act('p4', 'Weekly KPI update', 'deliverable', ['self'], 'every Monday for 10 weeks', 'required', 'doc', ['GEN']),
            act('p5', 'Free legal consultation', 'service', [], '', 'optional', 'doc', ['SC'], 'Whether BiT or a partner firm delivers it is not stated.'),
            act('p6', 'Coworking desk and conference room access', 'space', [], '', 'optional', 'doc', ['SC']),
            act('p7', 'Laptop and connectivity support', 'service', ['staff'], 'once', 'optional', 'doc', ['SC']),
            act('p8', 'Mental health counseling', 'service', [], '', 'optional', 'doc', ['SC']),
            act('p9', 'Funded conference attendance (about $5,000 to $6,000 per person)', 'event', [], '', 'optional', 'doc', ['SC']),
            act('p10', 'Housing stipend, $1,000 a month per team (rent or mortgage only)', 'money', ['ops'], 'monthly', 'optional', 'doc', ['SC']),
        ],
        finish=[
            fin('f1', 'Attend full time, in person, 40 hours a week', 'required', 'doc', ['WEQA', 'GEN']),
            fin('f2', 'Send the weekly KPI update every Monday', 'unknown', 'doc', ['GEN']),
            fin('f3', 'Complete the end-of-program survey', 'required', 'guess', ['WEPM'], 'The process map counts the survey as part of done.'),
            fin('f4', 'Grow toward the 25% target', 'unknown', 'guess', ['WEQA'], 'Scored at application and interviews as potential. Nothing checks it at the end.'),
        ],
        exits=[
            ex('x1', 'Removed for absences: a warning at the 4th, a one-to-one at the 5th, possible removal at the 6th', 'removed', 'doc', ['GEN', 'WEQA'],
               'Up to 5 virtual days are allowed, 6 with an accommodation.'),
            ex('x2', 'Withdraws from the program', 'dropout', 'guess', []),
            ex('x3', 'Flagged "At Risk" for attendance or engagement problems', 'other', 'doc', ['WEQA']),
        ],
        questions=[
            q('pq1', 'Is it about three months (Sept 1 to Nov 20) or 14 weeks?', 'The website and form say one thing, the process map another.'),
            q('pq2', 'What marks a participant Completed, and who records it?', 'No completion criteria are written down for W.E. Build.'),
            q('pq3', 'How is attendance recorded today, and who enters it?'),
            q('pq4', 'For how many months are the stipends paid, and who funds them?'),
            q('pq5', 'How are EIR coaching hours captured?'),
        ]),
    'post': post(
        {'marker': f('the end-of-program survey and a recorded completion status', 'doc', ['WEPM']),
         'event': f('Demo Day', 'guess', ['FORMS'], 'The Post-Accelerator form refers to "12 months post Demo Day". No W.E. Build page names one.'),
         'money': f('', 'unknown'),
         'alumni': f('founders who complete the program (27 alumni to date)', 'doc', ['MET', 'WEQA'], NO_ALUMNI)},
        offers=[
            offer('o1', 'Alumni Boost Award (application rounds in 2025 and 2026)', 'award', ['staff'], 'once a year', 'doc', ['WEQA']),
            offer('o2', 'Post-Accelerator Support: 6 to 12 months of coaching, desk space and stipends', 'referral', ['staff'], '', 'doc', ['FORMS'],
                  'Open to W.E. Build Cohort 3 on the 2026 form.'),
            offer('o3', 'Kept on the alumni list for engagement and reporting', 'network', ['staff'], '', 'doc', ['WEPM']),
        ],
        touch=[
            touch('t1', 'Quarterly alumni report in Airtable', 'every quarter', 'doc', ['WEPM']),
            touch('t2', 'Alumni check-ins', 'not set yet', 'guess', ['GEN'], 'Planned in the new CRM; how often is not decided.'),
        ],
        questions=[
            q('oq1', 'What does alumni status entitle someone to?'),
            q('oq2', 'Is there a Demo Day or graduation for W.E. Build?'),
            q('oq3', 'Does anything continue after the program, like coworking, coaching or introductions?'),
        ]),
    'tracking': track(
        {'system': f('Airtable (quarterly alumni reporting)', 'doc', ['WEPM']),
         'owner': f('', 'unknown'),
         'duration': f('', 'unknown'),
         'audience': f('', 'unknown', note='How often board and funder reports are needed is still TBD.')},
        metrics=[
            met('m1', 'Revenue', 'At application, at the end of the program and at alumni check-ins', '', 'doc', ['GEN']),
            met('m2', 'Capital raised', 'Outside capital, kept apart from BiT grants, including "Capital Raised 6mo Post-Grad"', '', 'doc', ['GEN', 'MET']),
            met('m3', 'Jobs', 'Employee counts over time (full-time, part-time, contractors)', '', 'doc', ['GEN', 'FORMS']),
            met('m4', 'Total investment per participant', 'The $25,000 award within about $40,000 of support, plus EIR hours at $75', '', 'doc', ['MET']),
            met('m5', 'Training hours per participant', 'Training, coaching and mentorship combined', '270+ hours', 'doc', ['MET']),
            met('m6', 'Relocation commitment rate', 'Non-Tulsa founders who commit to relocate, hire or engage', '60% or more', 'doc', ['MET']),
            met('m7', 'Growth during the program', 'Toward the published 25% growth goal', '25%', 'guess', ['WEQA'], 'Published as the goal; nothing measures it at the end.'),
        ],
        schedule=[
            when('w1', 'At application (baseline)', 'Application form: revenue, employees, primary growth KPI', 'doc', ['FORMS']),
            when('w2', 'Every Monday during the program', 'Weekly KPI update', 'doc', ['GEN']),
            when('w3', 'End of the program', 'End-of-program survey (Typeform)', 'doc', ['WEPM']),
            when('w4', '6 months after', 'Capital raised follow-up', 'doc', ['GEN']),
            when('w5', 'Every quarter after', 'Quarterly alumni report (Airtable)', 'doc', ['WEPM']),
        ],
        questions=[
            q('tq1', 'How long are alumni tracked after the program?', 'The post-program collection cadence is "not yet formalized".'),
            q('tq2', 'Who collects the numbers, and who checks them?'),
            q('tq3', 'Who receives the reports, and how often?'),
        ]),
}

# ---------------------------------------------------------------- BUILD UP
PHASES['build-up'] = {
    'participation': part(
        {'length': f('four weeks: four Saturdays, March 7 to 28, 2026', 'doc', ['BU-T', 'BU-C']),
         'format': f('', 'unknown', note='No source says in person or virtual.'),
         'commitment': f('four workshops plus at least one coaching session', 'doc', ['BU-T', 'GEN']),
         'start': f('an onboarding form and a knowledge assessment', 'guess', ['BU-T']),
         'money': f('a $100 completion incentive', 'doc', ['SC', 'GEN'], 'Paid only once the data room is complete. Not mentioned on the website.')},
        acts=[
            act('p1', 'Four themed workshops (Tech and CPG tracks, some sessions shared)', 'workshop', ['staff'], 'Saturdays, weekly', 'required', 'doc', ['BU-T', 'BU-C']),
            act('p2', 'One-to-one coaching', 'coaching', ['coach'], 'at least one session, booked through Calendly', 'required', 'doc', ['BU-T', 'SC']),
            act('p3', 'Data room: a checklist of 7 key business documents', 'deliverable', ['self'], '', 'required', 'doc', ['GEN', 'SC']),
            act('p4', 'Knowledge assessment', 'checkin', ['self'], '', 'unknown', 'guess', ['BU-T']),
            act('p5', 'iPad raffle for those with 3+ sessions and 2+ coaching sessions', 'other', ['staff'], 'once', 'optional', 'doc', ['GEN']),
        ],
        finish=[
            fin('f1', 'Attend the 4 workshops', 'required', 'doc', ['GEN', 'BU-T'], 'A status "Disqualified (missed too many sessions)" exists, but no number is written down.'),
            fin('f2', 'At least 1 coaching session', 'required', 'doc', ['GEN']),
            fin('f3', 'Complete the data room (7 documents)', 'required', 'doc', ['GEN']),
            fin('f4', 'Post-program assessment', 'unknown', 'guess', ['BU-T']),
        ],
        exits=[
            ex('x1', 'Disqualified for missing too many sessions', 'removed', 'doc', ['BU-T']),
            ex('x2', 'Withdraws', 'dropout', 'guess', []),
        ],
        questions=[
            q('pq1', 'Are all four workshops required, or how many can be missed?', '"4 workshops" and "missed too many sessions" cannot both be the rule.'),
            q('pq2', 'In person, virtual or hybrid?'),
            q('pq3', 'Is the $100 incentive current, and does it apply to both tracks?'),
        ]),
    'post': post(
        {'marker': f('a post-program assessment', 'doc', ['BU-T']),
         'event': f('week 4, "Pitch-Ready & Pathway-Ready"', 'doc', ['BU-C']),
         'money': f('the $100 completion incentive, paid by Operations after a W-9', 'doc', ['BU-T', 'GEN']),
         'alumni': f('', 'unknown', note=NO_ALUMNI)},
        offers=[
            offer('o1', 'A recommended next program (W.E. Build, a pitch night or Blueprint)', 'referral', ['pm', 'coach'], 'once', 'doc', ['GEN'],
                  'The program manager, coaches and facilitators recommend each founder\'s next program. "May feed into", not "does".'),
        ],
        touch=[
            touch('t1', 'Check-ins at 60 and 90 days', '60 and 90 days after', 'guess', ['GEN'], 'Planned, but out of scope for the first phase.'),
        ],
        questions=[
            q('oq1', 'Does a BUILD UP graduate become an alum of anything?'),
            q('oq2', 'Is there a fast track into a pitch night, Blueprint or W.E. Build?'),
        ]),
    'tracking': track(
        {'system': f('Google Sheets and Typeform, rolled up by hand; some measures in Affinity', 'doc', ['BU-T']),
         'owner': f('the program coordinator (recap report and scorecard)', 'doc', ['BU-T']),
         'duration': f('', 'unknown'),
         'audience': f('', 'unknown')},
        metrics=[
            met('m1', 'Entrepreneurs served', '', '', 'doc', ['BU-T']),
            met('m2', 'Coaching and training hours', '', '', 'doc', ['BU-T']),
            met('m3', 'Pre-accelerator graduates', '', '', 'doc', ['BU-T']),
            met('m4', 'Funds raised by company', '', '', 'doc', ['BU-T']),
            met('m5', 'Revenue achieved', '', '', 'doc', ['BU-T']),
            met('m6', 'Session attendance', 'Participants attending at least 3 sessions', '60% or more', 'doc', ['MET']),
            met('m7', 'Data room completion', 'Participants completing the document checklist', '75% or more', 'doc', ['MET']),
            met('m8', 'Satisfaction', 'A satisfaction score', '4.5 out of 5 or more', 'doc', ['MET'], 'Build Up states 12 goals with thresholds; only these 3 are written down.'),
        ],
        schedule=[
            when('w1', 'Each session', 'Sign-in sheet and Google Sheet', 'doc', ['BU-T']),
            when('w2', 'End of the program', 'Post-program assessment, recap report and programming scorecard', 'doc', ['BU-T']),
            when('w3', '60 and 90 days after', 'Check-ins (planned)', 'guess', ['GEN']),
        ],
        questions=[
            q('tq1', 'Is anything recorded about whether a founder validated their problem?'),
            q('tq2', 'Who collects outcomes after the four weeks, and for how long?'),
        ]),
}

# ---------------------------------------------------------------- Female Founders Pitch Night
PRIZES = 'prizes at Pitch Night: $10,000, $5,000, $2,500 and $1,000 Audience Choice; $100 for each company that does not win'
PHASES['ffpn'] = {
    'participation': part(
        {'length': f('six weeks', 'doc', ['FF']),
         'format': f('', 'unknown', note='Every session has a time in CT and there is a live Pitch Night, but no source says in person or virtual.'),
         'commitment': f('7 workshops, 8 hours of coaching and pitch rehearsals', 'doc', ['FF']),
         'start': f('an orientation', 'doc', ['FF']),
         'money': f(PRIZES, 'doc', ['SC', 'FF'], 'The page also says "up to $10,000 in awards"; the four tiers add up to $18,500.')},
        acts=[
            act('p1', 'Seven workshops: MVP validation, customers and markets, product roadmap, go-to-market, revenue models, pitch deck', 'workshop', ['staff'], 'weekly', 'unknown', 'doc', ['FF']),
            act('p2', '8 hours of one-to-one coaching', 'coaching', ['coach'], '', 'unknown', 'doc', ['FF']),
            act('p3', 'Pitch practices (May 12 and 14) and a dress rehearsal (May 20)', 'event', ['staff'], '', 'unknown', 'doc', ['FF']),
            act('p4', 'Pitch Night: a 5-minute pitch and 3 minutes of questions from judges', 'event', ['judges'], 'once', 'required', 'doc', ['FF']),
            act('p5', 'A 90-day executive plan', 'deliverable', ['self'], '', 'unknown', 'doc', ['FF'], 'Founders "leave with" it; nothing records it.'),
        ],
        finish=[
            fin('f1', 'Complete the full program to be eligible to pitch', 'required', 'doc', ['FF'], '"Complete the full program" is not defined anywhere.'),
            fin('f2', '7 workshops and 3 pitch rehearsals', 'unknown', 'doc', ['GEN']),
        ],
        exits=[
            ex('x1', 'Withdrawn: dropped out before completion', 'dropout', 'doc', ['FF']),
        ],
        questions=[
            q('pq1', 'What exactly must a founder do to "complete the full program", and who decides?', 'It decides who competes for the prizes.'),
            q('pq2', 'Are all 7 workshops and all 8 coaching hours required?'),
            q('pq3', 'Is the prize pool $18,500, or "up to $10,000"?'),
        ]),
    'post': post(
        {'marker': f('Pitch Night', 'doc', ['FF']),
         'event': f('Pitch Night, with prizes awarded', 'doc', ['FF']),
         'money': f('a prize, or $100 for companies that do not win', 'doc', ['FF', 'SC']),
         'alumni': f('', 'unknown', note='"Alumni engagement is informal and tracked as capacity allows."')},
        offers=[
            offer('o1', 'A path to next-step accelerators such as W.E. Build', 'referral', ['staff'], '', 'doc', ['FF', 'GEN'], '32 of 78 Female Founders (45%) went on to other BiT programs.'),
            offer('o2', 'Access to funders, accelerator partners and fellow entrepreneurs', 'network', ['staff'], '', 'doc', ['FF']),
            offer('o3', 'Tagged for Blueprint Fellowship or Build Up', 'referral', ['staff'], '', 'guess', ['FF']),
        ],
        touch=[
            touch('t1', 'Quarterly Reports: founders report what they won', 'every quarter', 'doc', ['FF']),
            touch('t2', 'Post-program engagement, in a separate Airtable', 'as capacity allows', 'doc', ['FF']),
        ],
        questions=[
            q('oq1', 'What does alumni status entitle someone to?'),
            q('oq2', 'Are introductions to funders made and recorded?'),
        ]),
    'tracking': track(
        {'system': f('Affinity measures and Quarterly Reports (Airtable)', 'doc', ['FF']),
         'owner': f('', 'unknown'),
         'duration': f('', 'unknown'),
         'audience': f('', 'unknown')},
        metrics=[
            met('m1', 'Entrepreneurs served', '', '', 'doc', ['FF']),
            met('m2', 'Coaching and training hours', '', '', 'doc', ['FF']),
            met('m3', 'Funds raised, before and after the program', '', '', 'doc', ['FF']),
            met('m4', 'Revenue after the program', '', '', 'doc', ['FF']),
            met('m5', 'New and existing clients', '', '', 'doc', ['FF']),
            met('m6', 'Progression to other BiT programs', 'Share who go on to another BiT program', '', 'doc', ['MET'], '32 of 78 (45%) in one count. What the 78 counts is not defined.'),
            met('m7', 'Prize won', 'Self-reported in Quarterly Reports', '', 'doc', ['FF']),
        ],
        schedule=[
            when('w1', 'At application', 'Funds raised before the program', 'guess', ['FF']),
            when('w2', 'Every quarter', 'Quarterly Reports (self-reported)', 'doc', ['FF']),
        ],
        questions=[
            q('tq1', 'How is funding after the program collected, rather than self-reported?'),
            q('tq2', 'Who checks a revenue figure before it is reported?'),
        ]),
}

# ---------------------------------------------------------------- Product Pitch Night
PHASES['ppn'] = {
    'participation': part(
        {'length': f('eight weeks: workshops Sept 22 to Oct 15, pitch practice Nov 11, Pitch Night Nov 12', 'doc', ['PPN'],
                     'The workshops cover about three and a half weeks; what happens between Oct 15 and Nov 11 is not stated.'),
         'format': f('hybrid: in-person evening and virtual midday workshops; pitch practice in person', 'doc', ['PPN']),
         'commitment': f('', 'unknown'),
         'start': f('', 'unknown'),
         'money': f(PRIZES, 'doc', ['SC', 'PPN'], 'No repayment, no interest and no equity.')},
        acts=[
            act('p1', 'Workshops, Sept 22 to Oct 15', 'workshop', ['staff'], '', 'unknown', 'doc', ['PPN']),
            act('p2', 'One-to-one coaching with program coaches', 'coaching', ['coach'], '', 'unknown', 'doc', ['PPN']),
            act('p3', '4 hours of in-person pitch practice and a dress rehearsal', 'event', ['staff'], '', 'unknown', 'doc', ['PPN']),
            act('p4', 'Introductions to Tulsa and Oklahoma manufacturing and innovation partners', 'service', ['partner'], '', 'unknown', 'doc', ['PPN']),
            act('p5', 'Manufacturing and supply chain plan, competitor analysis, IP position and financial projections', 'deliverable', ['self'], '', 'unknown', 'doc', ['PPN']),
            act('p6', 'Pitch Night', 'event', ['judges'], 'once', 'required', 'doc', ['PPN']),
        ],
        finish=[
            fin('f1', 'Complete the program to pitch', 'unknown', 'guess', ['PPN'], 'Female Founders states this rule. Product Pitch Night does not.'),
        ],
        exits=[
            ex('x1', 'Withdraws', 'dropout', 'guess', []),
        ],
        questions=[
            q('pq1', 'Must a founder complete the program to pitch? What counts as completing it?'),
            q('pq2', 'What happens between Oct 15 and Nov 11?'),
            q('pq3', 'Which activities are required, and who records attendance and coaching hours?'),
        ]),
    'post': post(
        {'marker': f('Pitch Night', 'doc', ['PPN']),
         'event': f('Pitch Night, Nov 12', 'doc', ['PPN']),
         'money': f('a prize, or $100 for companies that do not win', 'doc', ['PPN', 'SC']),
         'alumni': f('', 'unknown', note=NO_ALUMNI)},
        questions=[
            q('oq1', 'Does anything happen after Pitch Night?', 'Nothing is documented: no alumni status, follow-on support or next program.'),
            q('oq2', 'Are the manufacturing introductions tracked?'),
        ]),
    'tracking': track(
        {'system': f('Affinity measures', 'doc', ['PPN']),
         'owner': f('', 'unknown'),
         'duration': f('', 'unknown'),
         'audience': f('', 'unknown')},
        metrics=[
            met('m1', 'Entrepreneurs served', '', '', 'doc', ['PPN']),
            met('m2', 'Coaching and training hours', '', '', 'doc', ['PPN']),
            met('m3', 'Funds raised, before and after the program', '', '', 'doc', ['PPN']),
            met('m4', 'Revenue after the program', '', '', 'doc', ['PPN']),
            met('m5', 'New and existing clients', '', '', 'doc', ['PPN']),
        ],
        schedule=[
            when('w1', 'At application', 'Number of customers and traction', 'doc', ['PPN']),
        ],
        questions=[
            q('tq1', 'Is manufacturing progress tracked anywhere?'),
            q('tq2', 'How is "funds raised after the program" collected, and how often?'),
        ]),
}

# ---------------------------------------------------------------- 1921 Award
PHASES['award-1921'] = {
    'participation': part(
        {'length': f('one evening: the award ceremony', 'guess', ['1921']),
         'format': f('in person', 'guess', ['1921']),
         'commitment': f('attend the ceremony, which is required', 'doc', ['1921']),
         'start': f('awardees are notified', 'doc', ['1921']),
         'money': f('$1,921 for each awardee', 'doc', ['1921'], 'How and when it is paid is not stated.')},
        acts=[
            act('p1', 'Award ceremony, late May or early June', 'event', ['staff'], 'once', 'required', 'doc', ['1921', 'SC']),
            act('p2', 'Share their story, photos and testimonials', 'other', ['self'], '', 'unknown', 'guess', ['1921']),
        ],
        finish=[
            fin('f1', 'Attend the ceremony to receive the award', 'required', 'doc', ['1921']),
        ],
        exits=[
            ex('x1', 'Cannot attend the ceremony', 'other', 'doc', ['1921'], 'Nothing says whether the award is withheld, deferred or given to someone else.'),
        ],
        questions=[
            q('pq1', 'What happens if an awardee cannot attend? Has the rule ever been waived?'),
            q('pq2', 'When is the $1,921 paid?'),
            q('pq3', 'Does an award need a "completed" status at all?'),
        ]),
    'post': post(
        {'marker': f('the ceremony', 'guess', ['1921']),
         'event': f('the 1921 Awards Ceremony', 'doc', ['1921']),
         'money': f('$1,921', 'doc', ['1921']),
         'alumni': f('', 'unknown', note=NO_ALUMNI)},
        questions=[
            q('oq1', 'Does anything happen after the award, like recognition or introductions?'),
            q('oq2', 'Is consent to publicize collected, and where is it recorded?', 'The award stores biographies and third-party testimonials.'),
        ]),
    'tracking': track(
        {'system': f('Affinity (a People list)', 'doc', ['1921']),
         'owner': f('', 'unknown'),
         'duration': f('', 'unknown'),
         'audience': f('', 'unknown')},
        metrics=[
            met('m1', 'How the award will be used', 'The "prize use plan" asked on the application', '', 'doc', ['1921']),
            met('m2', 'Revenue and customer growth, 2020 to 2022', 'Application fields with fixed years; they cannot be added up', '', 'doc', ['1921'], 'Application narrative, not outcomes.'),
        ],
        schedule=[
            when('w1', 'At nomination', 'Application fields', 'doc', ['1921']),
        ],
        questions=[
            q('tq1', 'Should the 1921 Award track any outcomes after the award?'),
            q('tq2', 'Can the 2020 to 2022 fields be retired?'),
        ]),
}

# ---------------------------------------------------------------- First Friday Founders Market
PHASES['first-friday'] = {
    'participation': part(
        {'length': f('one evening, 6 to 9 PM', 'doc', ['FFFM']),
         'format': f('in person at BiT HQ, 124 Reconciliation Way', 'doc', ['FFFM']),
         'commitment': f('', 'unknown'),
         'start': f('', 'unknown'),
         'money': f('free vending space; no award', 'doc', ['FFFM', 'SC'])},
        acts=[
            act('p1', 'Sells at the market', 'event', ['self'], 'one evening', 'required', 'doc', ['FFFM']),
        ],
        finish=[
            fin('f1', 'Turns up and vends', 'unknown', 'guess', ['FFFM'], 'Nothing records whether a vendor attended.'),
        ],
        exits=[
            ex('x1', 'No-show on the night', 'other', 'guess', []),
        ],
        questions=[
            q('pq1', 'What time do vendors set up? Is being there for the full 6 to 9 PM required?'),
            q('pq2', 'Is attendance recorded?'),
            q('pq3', 'Is there any fee or commission on sales?'),
        ]),
    'post': post(
        {'marker': f('the end of the market evening', 'guess', ['FFFM']),
         'event': f('', 'unknown'),
         'money': f('', 'unknown'),
         'alumni': f('', 'unknown')},
        questions=[
            q('oq1', 'Is there any follow-up with vendors after a market?'),
            q('oq2', 'Are vendors ever invited into another BiT program?'),
        ]),
    'tracking': track(
        {'system': f('', 'unknown', note='There is no CRM list for this program; the form\'s responses have no recorded destination.'),
         'owner': f('', 'unknown'),
         'duration': f('', 'unknown'),
         'audience': f('', 'unknown')},
        metrics=[
            met('m1', 'Attendees', '"Hundreds of attendees" is published, but nothing counts them', '', 'guess', ['FFFM']),
            met('m2', 'Vendor sales', 'Not recorded today', '', 'guess', ['FFFM']),
        ],
        questions=[
            q('tq1', 'Is footfall counted at the markets?'),
            q('tq2', 'Where do vendor lists and past markets live?'),
        ]),
}

# ---------------------------------------------------------------- Future CEO Camp
PHASES['future-ceo'] = {
    'participation': part(
        {'length': f('one week, Monday to Friday, 8 AM to 4 PM', 'doc', ['FORMS']),
         'format': f('in person', 'guess', ['FORMS']),
         'commitment': f('full time for the camp week, plus the Saturday showcase', 'doc', ['FORMS']),
         'start': f('', 'unknown'),
         'money': f('meals: breakfast, lunch and snacks', 'doc', ['SC'])},
        acts=[
            act('p1', 'Camp days: building a business', 'workshop', ['staff'], 'every day for a week', 'required', 'doc', ['FORMS']),
            act('p2', 'Saturday showcase, 9 AM to 1 PM', 'event', ['self'], 'once', 'required', 'doc', ['FORMS']),
            act('p3', 'Meals during camp', 'service', [], 'daily', 'optional', 'doc', ['SC']),
        ],
        finish=[
            fin('f1', 'Attend the full camp week', 'unknown', 'guess', ['FORMS']),
            fin('f2', 'Present at the Saturday showcase', 'unknown', 'guess', ['FORMS']),
        ],
        exits=[
            ex('x1', 'Withdraws', 'dropout', 'guess', []),
        ],
        questions=[
            q('pq1', 'Who runs the camp days, and how many facilitators are there?'),
            q('pq2', 'What does a student need to do to finish camp?'),
        ]),
    'post': post(
        {'marker': f('the Saturday showcase', 'doc', ['FORMS']),
         'event': f('the showcase', 'doc', ['FORMS']),
         'money': f('', 'unknown'),
         'alumni': f('', 'unknown')},
        questions=[q('oq1', 'Does anything happen after camp for students or families?')]),
    'tracking': track(
        {'system': f('', 'unknown'), 'owner': f('', 'unknown'), 'duration': f('', 'unknown'), 'audience': f('', 'unknown')},
        metrics=[met('m1', 'Campers served', '', '', 'guess', [])],
        questions=[q('tq1', 'Are any outcomes tracked for campers?')]),
}

# ---------------------------------------------------------------- Post-Accelerator Support
PHASES['post-accelerator'] = {
    'participation': part(
        {'length': f('six to twelve months', 'doc', ['FORMS']),
         'format': f('in Tulsa', 'doc', ['FORMS']),
         'commitment': f('coaching at least 4 hours a month', 'doc', ['FORMS']),
         'start': f('', 'unknown'),
         'money': f('a living stipend, unlocked by a completed data room', 'doc', ['SC'], 'The stipend amount is recorded on 21 of 35 records; the rule behind it is not written down.')},
        acts=[
            act('p1', 'Business coaching, at least 4 hours a month', 'coaching', ['coach'], 'monthly', 'required', 'doc', ['FORMS']),
            act('p2', 'Desk space, if needed', 'space', [], '', 'optional', 'doc', ['FORMS']),
            act('p3', 'Data room: key business documents', 'deliverable', ['self'], '', 'required', 'doc', ['SC']),
            act('p4', 'Living stipend', 'money', ['ops'], '', 'unknown', 'doc', ['SC']),
        ],
        finish=[
            fin('f1', 'Stay in Tulsa for 12 months after Demo Day', 'required', 'doc', ['FORMS']),
            fin('f2', 'Complete the data room to unlock stipends', 'required', 'doc', ['SC']),
            fin('f3', 'Meet the 3 to 5 milestones set at application', 'unknown', 'guess', ['FORMS']),
        ],
        exits=[
            ex('x1', 'Leaves Tulsa', 'other', 'guess', ['FORMS']),
        ],
        questions=[
            q('pq1', 'Is Post-Accelerator Support still running in 2026?'),
            q('pq2', 'How are the milestones checked, and by whom?'),
        ]),
    'post': post(
        {'marker': f('', 'unknown'), 'event': f('', 'unknown'), 'money': f('', 'unknown'), 'alumni': f('', 'unknown')},
        questions=[q('oq1', 'What happens when the 6 to 12 months end?')]),
    'tracking': track(
        {'system': f('Affinity, the "Post Accelerators — Wrap Around Services Only" list', 'doc', ['SC']),
         'owner': f('', 'unknown'), 'duration': f('', 'unknown'), 'audience': f('', 'unknown')},
        metrics=[
            met('m1', 'Revenue', 'Last 12 months at application, plus quarterly projections', '', 'doc', ['FORMS']),
            met('m2', 'Employees, and plans to hire Tulsans', '', '', 'doc', ['FORMS']),
            met('m3', 'Capital raised', 'Amount sought in the next 6 to 12 months', '', 'doc', ['FORMS']),
            met('m4', 'Milestones met', 'The 3 to 5 milestones set at application', '', 'guess', ['FORMS']),
        ],
        schedule=[when('w1', 'At application', 'Application form', 'doc', ['FORMS'])],
        questions=[q('tq1', 'Are the revenue projections checked against actual revenue later?')]),
}

# ---------------------------------------------------------------- ARCH Accelerator
ARCH_NOTE = 'Assumed to match W.E. Build. Nothing ARCH-specific is written down.'
PHASES['arch'] = {
    'participation': part(
        {'length': f('about three months: March 30 to June 25, 2027', 'doc', ['FORMS']),
         'format': f('in person in Tulsa', 'doc', ['FORMS']),
         'commitment': f('20 hours a week', 'doc', ['FORMS']),
         'start': f('', 'unknown'),
         'money': f('', 'unknown')},
        acts=[act('p1', 'Training, coaching and mentorship like W.E. Build', 'workshop', ['staff'], '', 'unknown', 'guess', [], ARCH_NOTE)],
        finish=[fin('f1', 'Grow the business within 90 days of the program', 'unknown', 'doc', ['FORMS'], 'Asked on the application as a commitment.')],
        questions=[
            q('pq1', 'Is ARCH the next version of W.E. Build, or a separate program?'),
            q('pq2', 'What do ARCH participants receive?'),
        ]),
    'post': post(
        {'marker': f('', 'unknown'), 'event': f('', 'unknown'), 'money': f('', 'unknown'), 'alumni': f('', 'unknown')},
        questions=[q('oq1', 'What happens after ARCH? Does it lead to Post-Accelerator Support?')]),
    'tracking': track(
        {'system': f('', 'unknown'), 'owner': f('', 'unknown'), 'duration': f('', 'unknown'), 'audience': f('', 'unknown')},
        metrics=[
            met('m1', 'Revenue', '2026 revenue, asked at application', '', 'doc', ['FORMS']),
            met('m2', 'Employees', 'As of Sept 30, 2026, asked at application', '', 'doc', ['FORMS']),
            met('m3', 'Primary growth KPI', 'The KPI each founder names at application', '', 'doc', ['FORMS']),
        ],
        schedule=[when('w1', 'At application', 'Application form', 'doc', ['FORMS'])],
        questions=[q('tq1', 'Is ARCH tracked the same way as W.E. Build?')]),
}

# ---------------------------------------------------------------- AfroTech Scholarship
PHASES['afrotech'] = {
    'participation': part(
        {'length': f('the AfroTech conference', 'doc', ['FORMS']),
         'format': f('in person at the conference', 'guess', ['FORMS']),
         'commitment': f('attend the conference and the BiT happy hour', 'doc', ['FORMS']),
         'start': f('', 'unknown'),
         'money': f('a paid conference ticket; travel, hotel and meals are on the founder', 'doc', ['FORMS'])},
        acts=[
            act('p1', 'Attends AfroTech', 'event', ['self'], 'once', 'required', 'doc', ['FORMS']),
            act('p2', 'Serves as a BiT ambassador at the conference', 'other', ['self'], '', 'unknown', 'doc', ['FORMS']),
            act('p3', 'Attends the BiT happy hour', 'event', ['self'], 'once', 'required', 'doc', ['FORMS']),
        ],
        finish=[fin('f1', 'Attend the BiT happy hour', 'required', 'doc', ['FORMS'])],
        questions=[q('pq1', 'What does the ambassador role involve in practice?')]),
    'post': post(
        {'marker': f('the end of the conference', 'guess', []), 'event': f('', 'unknown'), 'money': f('', 'unknown'), 'alumni': f('', 'unknown')},
        questions=[q('oq1', 'Is there any follow-up after the conference?')]),
    'tracking': track(
        {'system': f('', 'unknown'), 'owner': f('', 'unknown'), 'duration': f('', 'unknown'), 'audience': f('', 'unknown')},
        metrics=[met('m1', 'Founders sent to AfroTech', '', '', 'guess', [])],
        questions=[q('tq1', 'Is anything tracked after the conference?')]),
}

# ---------------------------------------------------------------- Business Coaching
PHASES['business-coaching'] = {
    'participation': part(
        {'length': f('three months', 'doc', ['SC']),
         'format': f('', 'unknown'),
         'commitment': f('eight coaching sessions', 'doc', ['SC']),
         'start': f('matched with a coach', 'guess', ['SC']),
         'money': f('free to the participant', 'doc', ['SC'])},
        acts=[act('p1', 'Eight consecutive coaching sessions over three months', 'coaching', ['coach'], 'about every week and a half', 'required', 'doc', ['SC'])],
        finish=[fin('f1', 'Complete the eight sessions', 'unknown', 'guess', ['SC'], 'The intake records a "Completed" status; nothing says what earns it.')],
        exits=[ex('x1', 'Put "On Hold"', 'deferred', 'doc', ['SC'], 'What puts someone On Hold is not written down.')],
        questions=[q('pq1', 'What counts as completing coaching?'), q('pq2', 'Are sessions recorded anywhere?')]),
    'post': post(
        {'marker': f('the eighth session', 'guess', ['SC']), 'event': f('', 'unknown'), 'money': f('', 'unknown'), 'alumni': f('', 'unknown')},
        questions=[q('oq1', 'Is anyone referred to another BiT program after coaching?')]),
    'tracking': track(
        {'system': f('Airtable, the Business Coaching Intake', 'doc', ['SC']), 'owner': f('', 'unknown'), 'duration': f('', 'unknown'), 'audience': f('', 'unknown')},
        metrics=[met('m1', 'Coaching sessions delivered', 'Not recorded today; only the intake commitment is', '', 'guess', ['SC'])],
        questions=[q('tq1', 'Is anything tracked after coaching ends?')]),
}

# ---------------------------------------------------------------- Bookkeeping Services
PHASES['bookkeeping'] = {
    'participation': part(
        {'length': f('', 'unknown'), 'format': f('', 'unknown'), 'commitment': f('', 'unknown'), 'start': f('', 'unknown'), 'money': f('', 'unknown')},
        acts=[act('p1', 'Bookkeeping help', 'service', ['partner'], '', 'unknown', 'guess', [])],
        questions=[q('pq1', 'Who provides the bookkeeping, and for how long?'), q('pq2', 'Is it still running?')]),
    'post': post({'marker': f('', 'unknown'), 'event': f('', 'unknown'), 'money': f('', 'unknown'), 'alumni': f('', 'unknown')},
                 questions=[q('oq1', 'What happens when the help ends?')]),
    'tracking': track({'system': f('', 'unknown'), 'owner': f('', 'unknown'), 'duration': f('', 'unknown'), 'audience': f('', 'unknown')},
                      questions=[q('tq1', 'Is anything tracked for people who get bookkeeping help?')]),
}
