/**
 * Learning Center content. Each lesson is short (a few minutes), explains one idea, shows a
 * realistic example, and ends with a practical exercise — often inside ClearSpend.
 * This is general financial education, not personalized advice.
 */

export type LessonTrack = 'Foundations' | 'Budgeting' | 'Saving' | 'Credit and debt';

export interface Lesson {
  id: string;
  title: string;
  track: LessonTrack;
  minutes: number;
  summary: string;
  concept: string[];
  example: { title: string; lines: string[] };
  exercise: { prompt: string; steps: string[]; link?: { label: string; to: string } };
  takeaways: string[];
  check: { question: string; options: string[]; answer: number; explanation: string };
}

export const TRACKS: LessonTrack[] = ['Foundations', 'Budgeting', 'Saving', 'Credit and debt'];

export const LESSONS: Lesson[] = [
  {
    id: 'income-and-expenses',
    title: 'Understanding income and expenses',
    track: 'Foundations',
    minutes: 3,
    summary: 'The two numbers every money decision starts from — and the difference between them.',
    concept: [
      'Income is money that comes in: wages, freelance payments, scholarships, gifts. For planning, use take-home (net) pay — what actually lands in your account after taxes and deductions — not your salary before deductions.',
      'Expenses are money that goes out to pay for something. Some are fixed (rent, a phone plan) and stay the same each month; others are variable (groceries, dining out) and move with your choices.',
      'The difference is your cash flow: income minus expenses. Positive cash flow is what makes saving possible. Negative cash flow means you’re drawing on savings or borrowing to cover the gap.',
      'Moving money between your own accounts — paying your credit card from chequing, or moving money into savings — is a transfer, not an expense. Counting it as spending would count the same dollars twice.',
    ],
    example: {
      title: 'Maya’s month',
      lines: [
        'Take-home pay: $3,200 (two paycheques of $1,600).',
        'Fixed expenses: rent $1,250, phone $55, transit pass $156 = $1,461.',
        'Variable expenses: groceries $410, dining out $180, other $260 = $850.',
        'Cash flow: $3,200 − $2,311 = $889.',
        'She also paid $600 to her credit card. That’s a transfer — the purchases were already counted when she made them.',
      ],
    },
    exercise: {
      prompt: 'Find your own cash flow for last month.',
      steps: [
        'Open the Home dashboard and switch to last month.',
        'Note your income, spending and net cash flow.',
        'Check one large transaction: is it an expense, or a transfer between your own accounts?',
      ],
      link: { label: 'Open Home', to: '/' },
    },
    takeaways: ['Plan with take-home pay.', 'Cash flow = income − expenses.', 'Transfers between your own accounts aren’t spending.'],
    check: {
      question: 'You pay $500 from chequing to your credit card. How should that payment be recorded?',
      options: ['As a $500 expense', 'As a transfer between your accounts', 'As negative income'],
      answer: 1,
      explanation: 'The purchases on the card were already expenses. The payment just moves money between your accounts, so it’s a transfer.',
    },
  },
  {
    id: 'realistic-budget',
    title: 'Building a realistic monthly budget',
    track: 'Budgeting',
    minutes: 4,
    summary: 'Start from what you actually spend, not what you wish you spent.',
    concept: [
      'A budget is a plan for your money, not a punishment. The most common reason budgets fail is that they describe an ideal month instead of a real one.',
      'Start with your actual spending. Look at the last two or three months for each category and use the average as your first limit. Then adjust a few categories toward where you’d like them to be — small, specific changes stick better than big ones.',
      'Cover fixed costs first (housing, utilities, transportation, minimum debt payments), then essentials like groceries, then savings, then everything else.',
      'Leave some slack. A small “Other” buffer absorbs the surprises every month has, so one unexpected purchase doesn’t make the whole budget feel broken.',
    ],
    example: {
      title: 'Turning history into a plan',
      lines: [
        'Dining out over three months: $240, $205, $260 → average $235.',
        'Goal: spend a bit less without feeling deprived.',
        'First budget: $210 — about 10% lower than the average, not 50%.',
        'Groceries average $420, so the grocery budget starts at $420.',
        'After a month, review: was $210 realistic? Adjust from there.',
      ],
    },
    exercise: {
      prompt: 'Create one realistic budget.',
      steps: [
        'Open Budgets and select “Add budget”.',
        'Choose a category you spend on often.',
        'Use the suggested amount (based on your recent spending), then lower it slightly if you want to change the habit.',
      ],
      link: { label: 'Open Budgets', to: '/budgets' },
    },
    takeaways: ['Base budgets on real spending.', 'Change a few categories at a time.', 'Include a buffer for surprises.'],
    check: {
      question: 'Your grocery spending averaged $450 over three months. What’s a realistic first grocery budget?',
      options: ['$200, to force big savings', 'Around $420–$450', '$600, just in case'],
      answer: 1,
      explanation: 'Starting near your real average — maybe nudged slightly lower — gives you a budget you can actually keep.',
    },
  },
  {
    id: 'needs-and-wants',
    title: 'Needs versus wants',
    track: 'Foundations',
    minutes: 3,
    summary: 'A simple lens for deciding where to cut — and where not to.',
    concept: [
      'Needs are the costs of keeping your life running: housing, basic food, utilities, getting to work or school, insurance and minimum debt payments.',
      'Wants make life better but could be paused: restaurant meals, streaming, new clothes beyond the basics, upgrades. Wants are not bad — they’re often the point of earning money.',
      'Most purchases have a need part and a want part. You need groceries; you want the premium brand. You need a phone; you want the newest model. Seeing that split shows where flexibility really is.',
      'One popular starting guideline is 50/30/20: about 50% of take-home pay on needs, 30% on wants, 20% on saving or extra debt payments. It’s a rough guide, not a rule — in high-cost cities, needs often take more.',
    ],
    example: {
      title: 'Splitting a phone bill',
      lines: [
        'Current plan: $85 a month with unlimited data.',
        'A plan that covers actual usage: $45 a month.',
        'Need part: $45. Want part: $40.',
        'Keeping the $85 plan is fine — if that extra $40 a month is worth it to you.',
      ],
    },
    exercise: {
      prompt: 'Label five recent purchases.',
      steps: ['Open Transactions and look at last week.', 'For five purchases, decide: need, want, or a mix.', 'For one “mix”, estimate the want part in dollars.'],
      link: { label: 'Open Transactions', to: '/transactions' },
    },
    takeaways: ['Needs keep life running; wants make it better.', 'Many purchases are part need, part want.', 'Cut wants deliberately, not by guilt.'],
    check: {
      question: 'Which is the clearest example of a want?',
      options: ['Monthly rent', 'A second streaming subscription', 'Minimum credit card payment'],
      answer: 1,
      explanation: 'Rent and minimum payments are obligations. A second streaming service is something you could pause without disrupting your life.',
    },
  },
  {
    id: 'emergency-fund',
    title: 'Establishing an emergency fund',
    track: 'Saving',
    minutes: 4,
    summary: 'Why a cash buffer comes first, and how to build one without stalling.',
    concept: [
      'An emergency fund is money set aside for genuine surprises: a job loss, an urgent repair, a medical cost. Without one, emergencies tend to land on a credit card at high interest.',
      'A common guideline is three to six months of essential expenses. That can feel huge, so start with a smaller first milestone — such as $1,000 or one month of essentials — and build from there.',
      'Keep it somewhere safe and easy to reach, separate from your everyday account so it doesn’t blend into spending. A savings account is a common choice.',
      'Decide in advance what counts as an emergency. A sale is not an emergency; a broken laptop you need for work might be.',
    ],
    example: {
      title: 'Sizing the fund',
      lines: [
        'Essential expenses: rent $1,250 + groceries $400 + utilities and phone $150 + transit $156 + insurance $40 = $1,996 a month.',
        'First milestone: one month ≈ $2,000.',
        'Long-term target: three months ≈ $6,000.',
        'Saving $200 a month reaches the first milestone in 10 months.',
      ],
    },
    exercise: {
      prompt: 'Create an emergency fund goal.',
      steps: ['Add up your essential monthly expenses.', 'Open Savings Goals and create “Emergency fund” with a first milestone as the target.', 'Record any amount you’ve already set aside.'],
      link: { label: 'Open Savings Goals', to: '/goals' },
    },
    takeaways: ['Start with a small first milestone.', 'Keep the fund separate from spending money.', 'Define what an emergency is before one happens.'],
    check: {
      question: 'Where is an emergency fund usually best kept?',
      options: ['In your everyday chequing account', 'In a separate, easy-to-reach savings account', 'Invested in individual stocks'],
      answer: 1,
      explanation: 'Separate keeps it from blending into spending; easy to reach means it’s there when you need it. Investments can drop in value right when you need the money.',
    },
  },
  {
    id: 'lifestyle-inflation',
    title: 'Avoiding lifestyle inflation',
    track: 'Saving',
    minutes: 3,
    summary: 'How raises disappear — and a simple way to keep part of each one.',
    concept: [
      'Lifestyle inflation is when spending rises to match income. Each upgrade feels small — a nicer apartment, more takeout, a newer car — but together they can absorb an entire raise.',
      'The risk isn’t enjoying more money. It’s that higher fixed costs are hard to reverse, and saving never seems to get easier no matter how much you earn.',
      'A practical approach: decide what happens to a raise before it arrives. For example, send half of the increase to savings or debt and enjoy the other half.',
      'Watch fixed costs most closely. A one-time treat is easy to undo; a bigger monthly commitment isn’t.',
    ],
    example: {
      title: 'Splitting a raise',
      lines: [
        'Take-home pay rises from $3,200 to $3,500 a month (+$300).',
        'Plan: $150 to savings, $150 to enjoy.',
        'After a year: $1,800 saved and a noticeably better lifestyle.',
        'Without a plan, the whole $300 often disappears into everyday spending.',
      ],
    },
    exercise: {
      prompt: 'Look for creeping costs.',
      steps: ['Open Insights and check the month comparison.', 'Find a category that’s higher than six months ago.', 'Decide whether the increase reflects something you value.'],
      link: { label: 'Open Insights', to: '/insights' },
    },
    takeaways: ['Decide what a raise is for before it arrives.', 'Be most careful with new fixed costs.', 'Enjoying part of a raise is part of the plan.'],
    check: {
      question: 'You get a $200/month raise. Which plan best guards against lifestyle inflation?',
      options: ['Spend it all — you earned it', 'Save about half and enjoy the rest', 'Sign up for a $200/month car upgrade'],
      answer: 1,
      explanation: 'Splitting the raise lets you enjoy it while still growing your savings. A new fixed cost locks the whole raise away.',
    },
  },
  {
    id: 'subscriptions',
    title: 'Understanding recurring subscriptions',
    track: 'Budgeting',
    minutes: 3,
    summary: 'Small charges, big totals — and a habit for keeping them in check.',
    concept: [
      'Subscriptions are designed to be easy to start and easy to forget. Each one feels small, which is exactly why the total surprises people.',
      'Look at subscriptions as a yearly cost. $12.99 a month sounds trivial; $155.88 a year might change your mind.',
      'Free trials often turn into paid plans automatically. Record the end date when you start one.',
      'A simple habit: review every subscription once or twice a year and keep only the ones you’d sign up for again today.',
    ],
    example: {
      title: 'Adding it up',
      lines: [
        'Streaming $16.99 + music $10.99 + cloud storage $3.99 + gym $45.00.',
        'Total: $76.97 a month — about $924 a year.',
        'Cancelling the gym you rarely use saves $540 a year.',
      ],
    },
    exercise: {
      prompt: 'List and total your subscriptions.',
      steps: ['Open Recurring Bills and add each subscription you pay for.', 'Tick “This is a subscription” for each.', 'Check the yearly total, and mark one you’d cancel.'],
      link: { label: 'Open Recurring Bills', to: '/recurring?view=subscriptions' },
    },
    takeaways: ['Think in yearly totals.', 'Track trial end dates.', 'Keep what you’d sign up for again today.'],
    check: {
      question: 'A $9.99 monthly subscription costs about how much per year?',
      options: ['About $10', 'About $60', 'About $120'],
      answer: 2,
      explanation: '$9.99 × 12 = $119.88.',
    },
  },
  {
    id: 'irregular-expenses',
    title: 'Planning for irregular expenses',
    track: 'Budgeting',
    minutes: 4,
    summary: 'Turn “surprise” costs that happen every year into small monthly amounts.',
    concept: [
      'Many “unexpected” expenses aren’t really unexpected — they just don’t happen monthly: insurance renewals, car maintenance, holiday gifts, annual fees, textbooks.',
      'When they arrive, they can wreck an otherwise good month. The fix is a sinking fund: estimate the yearly cost, divide by 12, and set that amount aside each month.',
      'You can track a sinking fund as a savings goal with a target date, or add the cost as a yearly bill so it shows up in your upcoming list.',
      'Over a year, irregular expenses often add up to as much as a month’s rent. Seeing that number makes your budget much more honest.',
    ],
    example: {
      title: 'A yearly plan',
      lines: [
        'Tenant insurance $240 + gifts $600 + bike repairs $180 + textbooks $300 = $1,320 a year.',
        'Monthly set-aside: $1,320 ÷ 12 = $110.',
        'When the insurance renewal arrives, the money is already there.',
      ],
    },
    exercise: {
      prompt: 'Plan for one irregular cost.',
      steps: ['Pick one expense that comes once or twice a year.', 'Create a savings goal with that amount and its due date — or add it as a yearly bill.', 'Note the monthly amount ClearSpend says you need.'],
      link: { label: 'Open Savings Goals', to: '/goals' },
    },
    takeaways: ['Irregular isn’t the same as unexpected.', 'Yearly cost ÷ 12 = monthly set-aside.', 'Planned costs stop feeling like emergencies.'],
    check: {
      question: 'Car maintenance costs about $600 a year. How much should you set aside monthly?',
      options: ['$25', '$50', '$100'],
      answer: 1,
      explanation: '$600 ÷ 12 = $50 a month.',
    },
  },
  {
    id: 'savings-habits',
    title: 'Building consistent savings habits',
    track: 'Saving',
    minutes: 3,
    summary: 'Consistency beats size. Make saving the default, not a decision.',
    concept: [
      '“Pay yourself first”: move money to savings when you’re paid, before everyday spending starts. Whatever is left is what you have to spend.',
      'Automation removes willpower from the equation. Many banks let you schedule a transfer to savings on payday.',
      'Start smaller than you think. A small amount you keep up beats a big amount you abandon. You can raise it later — for example, whenever your income rises.',
      'Record your progress. Watching a goal fill up is one of the strongest motivators to keep going.',
    ],
    example: {
      title: 'Small amounts add up',
      lines: [
        '$25 every paycheque, paid every two weeks = 26 × $25 = $650 a year.',
        'Raising it to $40 after six months: $325 + $520 ≈ $845 in the first year.',
        'No single transfer was large enough to strain a budget.',
      ],
    },
    exercise: {
      prompt: 'Record a contribution this week.',
      steps: ['Open Savings Goals.', 'Add a contribution to any goal — even a small one.', 'Consider scheduling a recurring payday transfer at your bank.'],
      link: { label: 'Open Savings Goals', to: '/goals' },
    },
    takeaways: ['Save first, spend what’s left.', 'Automate where you can.', 'Start small and increase over time.'],
    check: {
      question: 'Which approach usually leads to more consistent saving?',
      options: ['Saving whatever is left at the end of the month', 'Moving a set amount to savings on payday', 'Waiting until you earn more'],
      answer: 1,
      explanation: 'Saving first, automatically, makes it the default. End-of-month leftovers are often zero.',
    },
  },
  {
    id: 'credit-card-payments',
    title: 'Understanding credit card payments',
    track: 'Credit and debt',
    minutes: 4,
    summary: 'Statement balance, minimum payment, and how to avoid paying interest.',
    concept: [
      'Each billing cycle your card issues a statement showing the statement balance (what you owed at the end of the cycle), a minimum payment, and a due date.',
      'On most cards, paying the full statement balance by the due date means you pay no interest on purchases. This interest-free window is called the grace period. Check your card’s terms, because cash advances and some balance transfers usually charge interest right away.',
      'Paying only the minimum keeps your account in good standing, but the remaining balance starts collecting interest — often around 20% a year on Canadian credit cards.',
      'In ClearSpend, record purchases on the card as expenses when you make them, and the payment from your bank account as a transfer to the card. That way nothing is counted twice.',
    ],
    example: {
      title: 'One statement, three choices',
      lines: [
        'Statement balance $800, minimum payment $24, interest rate 20.99% a year.',
        'Pay $800 by the due date: no interest on those purchases.',
        'Pay $24: about $776 carries over and starts collecting interest — about $14 in the first month.',
        'Pay $400: better than the minimum, but interest still applies to the remaining $400.',
      ],
    },
    exercise: {
      prompt: 'Set up your card the right way in ClearSpend.',
      steps: ['In Settings → Accounts, add your credit card as a “Credit card” account.', 'Record your next card payment as a transfer from chequing to the card.', 'Check that your spending total doesn’t change when you add the payment.'],
      link: { label: 'Open Settings', to: '/settings#accounts' },
    },
    takeaways: ['Pay the full statement balance when you can.', 'The minimum avoids penalties, not interest.', 'Card payments are transfers, not spending.'],
    check: {
      question: 'What usually avoids interest on credit card purchases?',
      options: ['Paying the minimum on time', 'Paying the full statement balance by the due date', 'Paying anything before the next statement'],
      answer: 1,
      explanation: 'On most cards the grace period only applies when the full statement balance is paid by the due date.',
    },
  },
  {
    id: 'high-interest-debt',
    title: 'Recognizing the impact of high-interest debt',
    track: 'Credit and debt',
    minutes: 4,
    summary: 'Why paying a little more than the minimum makes such a big difference.',
    concept: [
      'High-interest debt — like a credit card balance at around 20% a year — grows quickly because interest is charged on the remaining balance every month.',
      'When payments are small, much of each payment goes to interest rather than reducing what you owe. That’s why minimum-only balances can take years to clear.',
      'Paying extra goes straight to the balance, which shrinks the interest charged next month. The effect compounds in your favour.',
      'Two common strategies: the avalanche (put extra money toward the highest-interest debt first, which saves the most interest) and the snowball (clear the smallest balance first for quick wins). The best one is the one you’ll stick with.',
    ],
    example: {
      title: '$2,000 at 21% a year',
      lines: [
        'Paying $60 a month: about 4 years to clear it, roughly $1,000 in interest.',
        'Paying $150 a month: about 15 months, roughly $300 in interest.',
        'The extra $90 a month saves around $700 and nearly three years.',
        'Figures are approximate and assume no new purchases.',
      ],
    },
    exercise: {
      prompt: 'Make your debt visible.',
      steps: ['Make sure your “Debt Payments” category has your loan payments in it.', 'Add any loan payments as recurring bills.', 'Consider a goal for an extra monthly payment toward your highest-interest balance.'],
      link: { label: 'Open Recurring Bills', to: '/recurring' },
    },
    takeaways: ['Interest is charged on the remaining balance.', 'Extra payments shrink future interest.', 'Avalanche saves the most; snowball builds momentum.'],
    check: {
      question: 'Why do minimum payments on high-interest debt take so long to pay off?',
      options: ['Banks pause interest on small payments', 'Much of each payment goes to interest instead of the balance', 'Minimum payments only count every second month'],
      answer: 1,
      explanation: 'With a small payment, a large share covers that month’s interest, so the balance shrinks slowly.',
    },
  },
  {
    id: 'achievable-goals',
    title: 'Setting achievable financial goals',
    track: 'Saving',
    minutes: 3,
    summary: 'Turn “save more” into a number, a date and a monthly amount.',
    concept: [
      'Vague goals (“save more”, “spend less”) are hard to act on. Specific goals answer three questions: how much, by when, and how much per month.',
      'Work backwards from the date: the amount you still need, divided by the months left, gives you a monthly target. If that number doesn’t fit your budget, change the date or the amount — not your commitment to the goal.',
      'Fewer goals work better. Two or three active goals are easier to fund than eight.',
      'Check progress regularly and adjust without guilt. Moving a date because life changed is planning, not failure.',
    ],
    example: {
      title: 'A laptop goal',
      lines: [
        'Target: $1,500 in 10 months.',
        'Monthly amount: $1,500 ÷ 10 = $150.',
        'Budget has room for $100 → either extend to 15 months, or trim dining out by $50.',
      ],
    },
    exercise: {
      prompt: 'Make one goal specific.',
      steps: ['Open Savings Goals and create or edit a goal.', 'Give it a target amount and a target date.', 'Check the monthly amount ClearSpend calculates and decide whether it fits.'],
      link: { label: 'Open Savings Goals', to: '/goals' },
    },
    takeaways: ['Amount + date = monthly target.', 'Adjust the date or amount if the monthly figure doesn’t fit.', 'Focus on two or three goals.'],
    check: {
      question: 'You need $1,200 more for a goal due in 8 months. What monthly amount gets you there?',
      options: ['$100', '$150', '$200'],
      answer: 1,
      explanation: '$1,200 ÷ 8 = $150 a month.',
    },
  },
  {
    id: 'spending-patterns',
    title: 'Evaluating spending patterns',
    track: 'Foundations',
    minutes: 4,
    summary: 'Read trends, not single months — and look at how often, not just how much.',
    concept: [
      'One month can mislead. A month with an annual bill or a big purchase looks expensive; a quiet month looks thrifty. Look at three months or more before deciding something has changed.',
      'Separate frequency from size. Spending more on coffee might mean more visits or pricier orders — the fix is different for each.',
      'Spot one-offs. A large purchase that won’t repeat shouldn’t drive your budget; a steady creep across several months probably should.',
      'Compare spending to what you value. Spending a lot on something you love isn’t a problem. Spending a lot on something you don’t care about is the easiest money to redirect.',
    ],
    example: {
      title: 'Reading a transportation trend',
      lines: [
        'Transportation: $160, $185, $210, $240 over four months.',
        'Transit pass constant at $156 — the increase is rideshares.',
        'Rideshare trips: 1 → 3 → 5 → 8 a month at about $11 each.',
        'Question to ask: is it convenience I value, or a habit that crept in?',
      ],
    },
    exercise: {
      prompt: 'Investigate one pattern.',
      steps: ['Open Insights and find a category that changed.', 'Open its transactions and count how often you spent there.', 'Add a note to one transaction explaining what you found.'],
      link: { label: 'Open Insights', to: '/insights' },
    },
    takeaways: ['Use three or more months before deciding.', 'Ask: more often, or more each time?', 'Redirect spending you don’t value first.'],
    check: {
      question: 'Your dining spending jumped this month because of one birthday dinner. What does that suggest?',
      options: ['A new habit you should budget for', 'Probably a one-off — watch the next few months', 'You should stop dining out'],
      answer: 1,
      explanation: 'A single event is a one-off. A trend shows up over several months.',
    },
  },
];

export function findLesson(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}
