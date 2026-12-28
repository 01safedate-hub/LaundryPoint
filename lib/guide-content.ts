// Text for the in-app guides. Each step points at a menu item (href) so the guide can highlight it.
// Steps for pages a person cannot open are hidden automatically.

export type GuideStep = {
  id: string;
  title: string;
  href?: string; // menu item to highlight and the page to open
  alt?: string[]; // other hrefs that count as the same page (e.g. plans vs manage plan)
  target?: string; // highlight something other than a menu item (data-guide value)
  body: string[];
  points?: string[];
  tip?: string;
  always?: boolean; // show even when the page is not in this person's menu
};

export type GuideChapter = { id: string; title: string; summary: string; roles: string[] | "all"; steps: GuideStep[] };

// ---------------- Customers ----------------
export const CUSTOMER_STEPS: GuideStep[] = [
  {
    id: "welcome", title: "Welcome to LaundryPoint", always: true,
    body: ["This short guide shows you around your account in about two minutes.", "Skip any step, or close it and carry on later. Open it again any time from Getting started in the menu."],
  },
  {
    id: "dashboard", title: "Your dashboard", href: "/dashboard",
    body: ["Your home page. It shows your pickup location, your latest orders and anything waiting for you."],
    tip: "Add your pickup location first so we can tell you prices and send agents to the right place.",
  },
  {
    id: "book", title: "Book a pickup", href: "/request",
    body: ["Ask us to collect your clothes. Pickup and delivery transport is paid online before we send an agent."],
    points: ["On a monthly plan, your clothes count against your plan allowance.", "You can also bring clothes to our Ifite hub yourself."],
  },
  {
    id: "orders", title: "Track your orders", href: "/orders",
    body: ["Follow each order from pickup to delivery."],
    points: [
      "When the agent arrives, they show you a 4-digit code. Enter it in the order so you know it is really them.",
      "The agent counts your clothes and sends you a bill. Check every line, accept it, then pay online.",
      "On delivery, enter the code the agent shows you to confirm you have your clothes.",
    ],
    tip: "Never pay an agent in cash. All payments are online or at the hub.",
  },
  {
    id: "plans", title: "Monthly plans", href: "/subscriptions", alt: ["/subscriptions/manage"],
    body: ["A plan covers a set number of pieces each month, with pickup and delivery included for covered clothes.", "If you already have a plan, this is where you manage it."],
  },
  {
    id: "customs", title: "My customs", href: "/my-customs",
    body: ["Your lodge or business has its own LaundryPoint account and rates. You can see it here."],
  },
  {
    id: "cleaning", title: "House cleaning", href: "/cleaning/my",
    body: ["We also clean homes and offices. Request a quote, choose a day, and pay online."],
    points: ["Give the crew lead your arrival code when they arrive.", "When you are happy with the work, give them your completion code."],
  },
  {
    id: "extra", title: "Pickup bills", href: "/account/extra-clothes",
    body: ["If a plan pickup has more pieces than your plan covers, or items your plan does not include, the bill appears here. Pay it online."],
  },
  {
    id: "settings", title: "Your settings", href: "/account",
    body: ["Your details, pickup location, password and email, and your order history."],
  },
  {
    id: "done", title: "You are all set", always: true, target: "/guide",
    body: ["That is everything. Getting started in the menu shows what you have seen and lets you open any step again.", "Questions? Message us on WhatsApp from any page."],
  },
];

// ---------------- Staff ----------------
const ALL = "all" as const;
const DESK = ["cashier", "secretary", "admin", "super_admin"];
const OFFICE = ["secretary", "admin", "super_admin"];

export const STAFF_CHAPTERS: GuideChapter[] = [
  {
    id: "start", title: "Getting started", roles: ALL,
    summary: "Your home page, pay terms, details, shifts, leave, savings, company money, the suggestion box and settings. Everyone does this chapter first.",
    steps: [
      { id: "welcome", title: "Welcome to the staff app", always: true,
        body: ["This guide walks you through every page you use, one chapter at a time. You only see chapters for your job.", "Skip any step, close the guide and come back later from Staff guide in the menu. Your progress is saved."] },
      { id: "home", title: "Home", href: "/staff",
        body: ["Your starting point. Salaried staff see their salary for the cycle: the full amount if we close in profit and half if we close at a loss, how far this cycle is from break-even, and how last cycle closed. Marketing agents see their commission: clothes paid for, current rate, what they have earned so far and what they can expect by the end of the cycle."],
        tip: "A cycle runs from the 10th of one month to the 9th of the next." },
      { id: "terms", title: "Pay terms", href: "/staff/terms",
        body: ["How you are paid, in writing. You accept them once before you start, and again if they change."],
        points: [
          "Salaried staff: one salary. 100% when the cycle closes in profit (or at break-even), 50% when it closes at a loss.",
          "Marketing agents: commission only, from 20% to 40% of what your clients pay, rising with the clothes paid for in the cycle; full rate for a client's first 3 months, half after that, until month 12.",
          "Someone who is both (for example washer and marketing agent) gets the salary for the other job and commission on top.",
        ] },
      { id: "details", title: "My details", href: "/staff/onboarding",
        body: ["Your personal details, NIN, bank account, someone who knows you well, and a live photo. Save and send it for review: you must finish this before you can work."],
        points: ["Your bank account name must match your name, or pay cannot be sent.", "Your photo is private: only the super admin sees it."] },
      { id: "shifts", title: "My shifts and check-in", href: "/staff/my-shifts",
        body: ["Your upcoming shifts and attendance. Check in with GPS when you start."],
        points: ["You must be within 150 metres of your station to check in.", "Turn on location and allow it for this site, or check-in will fail."],
        tip: "Marketing agents only receive jobs after checking in." },
      { id: "leave", title: "Leave and shift swaps", href: "/staff/leave",
        body: ["Ask for leave or swap a shift with a colleague who has the same role."],
        points: ["A swap needs your colleague to accept, then a manager to approve.", "Leave is counted in calendar days and needs approval.", "You can cancel a future request yourself."] },
      { id: "savings", title: "My savings", href: "/staff/savings",
        body: ["At least 10% of the salary you receive each cycle is kept as your savings and paid back to you in full when you leave. You can raise it to 15% or 20%, never lower. Track it here."],
        tip: "Savings are taken from what you actually receive: in a loss cycle, 10% of the half salary." },
      { id: "company", title: "Company money", href: "/staff/company",
        body: ["Open books for salaried staff. See the cycle as it happens: what the company made (client payments after agent commission), the rent saving recorded as an expense every day, the full salary bill for all staff, and every approved expense with its receipt."],
        points: [
          "Every cycle starts in the red by the salary bill, and the rent saving is added each day. Each client payment closes the gap.",
          "Clothes to break even: how many more clothes paid for would get us there, based on what we really earn per item. It goes up as soon as an expense is added.",
          "If we are heading for a loss, everyone gets a heads-up on the 20th.",
          "When the super admin closes a cycle, you get an email with the result and your salary, and another when it is paid.",
        ] },
      { id: "suggestions", title: "Suggestion box", href: "/staff/suggestions",
        body: ["Send ideas to bring in more clients, cut a cost or make the work easier. You can send without your name. Replies show here."] },
      { id: "settings", title: "Settings and dark mode", href: "/staff/settings",
        body: ["Choose Light, Dark, or Match my phone. Match my phone switches automatically when your phone goes into dark mode."] },
      { id: "menu", title: "Arrange your menu", target: "nav-edit", always: true,
        body: ["Put the pages you use most at the top.", "Tap Arrange menu, then pin a page to move it into Pinned, or drag the handle to change the order. On a phone you can use the up and down arrows instead."],
        tip: "Reset to default puts everything back." },
      { id: "guide", title: "Come back any time", href: "/staff/guide", always: true,
        body: ["Staff guide in the menu lists every chapter for your job, with your progress. Open any chapter again, or read it all as text."] },
    ],
  },
  {
    id: "desk", title: "Front desk and orders", roles: DESK,
    summary: "Finding orders, walk-in customers, shelves, customs, pickup calls, counting money and spending.",
    steps: [
      { id: "orders", title: "Orders", href: "/staff/orders",
        body: ["Search any order by number, shelf, or the customer's name, phone or email. Open one for the full history, items, payments and photos."] },
      { id: "walkin", title: "Walk-in orders", href: "/staff/walkin",
        body: ["For customers who come to the hub."],
        points: [
          "Search the customer, or add them with name and phone. Email is optional: you can add it later from the order.",
          "Count the clothes in front of them and add each line.",
          "Take payment: POS (enter the receipt number), bank transfer (enter the sender name) or cash, into the right money point. Or send an online payment link.",
          "If they want delivery, add their location to work out the delivery fee.",
          "When they collect, mark that the customer has collected their clothes.",
        ],
        tip: "Walk-in orders join the same wash queue as online orders." },
      { id: "deskpaylater", title: "Pay later at the desk", href: "/staff/walkin", always: true,
        body: ["If a walk-in customer cannot pay after counting, open Customer cannot pay now: pay later, type why, and save. The order goes into the wash queue."],
        points: [
          "Never release unpaid clothes. Collection and delivery stay blocked until the bill is paid.",
          "A customer can owe on at most 3 orders at once.",
          "When they pay, open the order and record it in the yellow Not paid yet box: cash, POS or bank transfer, and which money point.",
          "If they paid less than the bill, change Amount received to what they actually paid, choose why and say what happened. It is saved as a short payment, the super admin is told, and the agent's commission is worked out on what was really paid.",
        ] },
      { id: "twice", title: "Do not record an expense twice", href: "/staff/expenses",
        body: ["If the same amount is already recorded around that date, or the receipt picture was used before, the app shows it to you. Check it. Save again only if it really is a different payment, and say why."] },
      { id: "inventory", title: "Inventory", href: "/staff/inventory", always: true,
        body: ["Keep every chemical and supply here: detergent, liquid soap, fabric softener, stain removers and anything else. Add the item once, with a photo and description, then record each purchase."],
        points: [
          "Record a purchase only in Inventory, not again under expenses, or the money is counted twice.",
          "Press Finished when one purchase is used up. You can only add the next one after that.",
          "For stain removers the page shows the money collected against what it cost.",
        ] },
      { id: "extras", title: "Packaging and stain removal", href: "/staff/walkin", always: true,
        body: ["Every new order carries ₦200 packaging, added to the bill automatically. Stain removal is charged for each clothing item: open Stain removal on the order, choose the item and how bad the stain is."],
        points: [
          "Single spot ₦200: one small mark, about coin size, that comes out with one treatment.",
          "Multiple spots ₦500: two or more marks on the same item.",
          "Extreme stain ₦1,500: a large area, old set-in stains, colour run, mildew or heavy oil.",
          "If you charge less, say why. If the bill is already settled, record the stain money at the same time.",
          "If a stain remover is listed, choose the one you used. That is how its profit is worked out.",
          "Agents earn nothing on packaging or stain fees.",
        ] },
      { id: "unpaid", title: "Unpaid orders", href: "/staff/unpaid",
        body: ["Every walk-in and quick order that still owes money, oldest first, with the total owed."],
        points: [
          "Transfers to check: an agent says the customer transferred. Find the money in the Laundrypoint commerce account, then open the order and confirm it. Only cashiers, secretaries and admins can confirm.",
          "Pay later: call or WhatsApp the customer (tap their number). Customers with an email also get reminders on day 1 and day 3.",
          "Orders over 3 days old are shown in red.",
        ],
        tip: "Never confirm a transfer you cannot see in the bank. Once confirmed, the clothes can be released or delivered." },
      { id: "deskemail", title: "Add a customer's email later", href: "/staff/walkin", always: true,
        body: ["Customers added without an email show a yellow box on their order. Type the email and save. We send them a link to choose a password, and delivery can then be arranged."] },
      { id: "shelves", title: "Shelf map", href: "/staff/shelves",
        body: ["Shows which order is on which of the 63 shelves. A shelf frees itself when its order is delivered or collected."],
        points: ["Red means the order has waited over 2 days: call the customer."] },
      { id: "customs", title: "Customs", href: "/staff/customs",
        body: ["Businesses and student lodges with their own rates and a manager."],
        points: ["Every custom is prepaid: record a deposit before taking clothes in.", "Each batch of clothes becomes its own order."] },
      { id: "calls", title: "Subscription pickup calls", href: "/staff/subscription-pickup-calls",
        body: ["Plan customers whose next planned pickup is due in the next 24 hours. Call them to remind them and log the outcome."],
        tip: "These are reminders, not booked orders. Nothing is collected until the customer books." },
      { id: "studentids", title: "Student IDs", href: "/staff/student-ids",
        body: ["Students pay for a student plan, then wait here while you check their ID."],
        points: ["Approve: the plan starts today.", "Reject: the plan is cancelled and a full refund is listed for an admin to pay back."] },
      { id: "problems", title: "Customer problems", href: "/staff/issues",
        body: ["Complaints and problems customers raise on their orders. Call the customer, find out what happened, and answer."],
        points: ["You may be allowed to refund up to a limit. Bigger refunds go up to the super admin with the amount you suggest."] },
      { id: "count", title: "Count money", href: "/staff/count",
        body: ["At the end of the day, count each cash drawer, POS and bank account and enter the total held, including earlier days."],
        tip: "Count what is really there. The super admin compares it with what the system expects." },
      { id: "expense", title: "Record an expense", href: "/staff/expenses",
        body: ["Fuel, supplies, repairs. Every expense needs a receipt or bank debit screenshot and a short label, and counts only after the super admin approves it. Approved expenses appear in Company money straight away."],
        tip: "Once a cycle is closed, no expense dated in it can be added. Record late receipts promptly." },
      { id: "support", title: "Customer support", href: "/staff/support",
        body: ["WhatsApp conversations customers start with us. Answer them here. You hear a sound when a new message arrives; you can mute it."] },
    ],
  },
  {
    id: "office", title: "Dispatch and the hub", roles: OFFICE,
    summary: "Sending agents, online and instant orders, receiving bags, the wash queue, the roster and agent checks.",
    steps: [
      { id: "dispatch", title: "Dispatch", href: "/staff/dispatch",
        body: ["Paid pickups waiting for an agent, and those on the way."],
        points: ["Choose an agent for each waiting pickup.", "You can change the agent until they reach the customer.", "Cancel and refund a booking only after talking to the customer."] },
      { id: "online", title: "Online orders", href: "/staff/online",
        body: ["Every order customers booked and paid online, from pickup to delivery. Use it to see where each order is."] },
      { id: "instant", title: "Instant orders", href: "/staff/instant",
        body: ["Customers who paid extra for a fast return. Most urgent first, with time left. Late ones are flagged."] },
      { id: "receiving", title: "Receiving", href: "/staff/receiving",
        body: ["Bags agents bring back to the hub."],
        points: ["Open the bag and check every line against the clothes.", "Mark each line correct, or fix the category if it is wrong.", "Then mark the order received and put it on a shelf."],
        tip: "On plan orders the allowance is based on total pieces, not prices." },
      { id: "hub", title: "Wash queue", href: "/staff/hub",
        body: ["Orders in the hub: received, being washed, and ready."],
        points: ["Start washing a received order.", "When folded and packed, mark it ready and say which shelf it is on."] },
      { id: "roster", title: "Shift roster", href: "/staff/roster",
        body: ["Set each agent's weekly working pattern, then create the shifts. Agents can only check in during a shift, and automatic dispatch only uses checked-in agents."] },
      { id: "clients", title: "Who brought this client", href: "/staff/walkin", always: true,
        body: ["When a client comes to the hub and says a marketing agent sent them, record the agent on the order (Brought by). The client stays that agent's for 12 months, and the agent earns commission on what the client pays."],
        tip: "Ask every new client: did one of our agents send you?" },
      { id: "verify", title: "Verify agents", href: "/staff/agent-verification",
        body: ["New commission agents come to the hub. Compare their original NIN document with their details and check their face matches their photo. The super admin activates them."] },
    ],
  },
  {
    id: "agent", title: "Marketing agents: clients, pickups and deliveries", roles: ["delivery_agent", "commission_agent"],
    summary: "How you earn, bringing clients, prices, your jobs, codes at the door, failed visits, referrals and your commission.",
    steps: [
      { id: "bringagent", title: "Bringing a new agent", href: "/staff/my-target",
        body: ["Contact management with their name and phone number, and tell them they must visit us in person to be fully onboarded. Once management records that you brought them, you get 5% of their commission for 30 days from their first paid order."] },
      { id: "earn", title: "How you earn", href: "/staff/my-target",
        body: ["As a marketing agent you are paid commission only. You bring clients, and you pick up and deliver for them."],
        points: [
          "Your rate depends on the clothes all your clients paid for in the cycle (10th to the 9th): under 100 clothes 20%, 100 to 199 clothes 30%, then 1% more for every 50 clothes from 200, up to 40% at 700 or more. Big items (duvets, curtains, suits, agbada, two-piece sets) count as 2.",
          "New clients pay you the most: full rate on their orders for their first 3 months with you, half rate from month 4 to month 12, nothing after 12 months.",
          "Subscriptions: 30% of each subscription payment in the first 2 months of the subscription, then 10%, until the client's month 12. They do not count toward your clothes.",
          "We use what the client actually paid. If they pay less than the bill, you earn on what they paid. Later refunds or extra payments show as corrections on your next cycle.",
          "My commission shows your clothes, rate, how many more clothes to the next rate, what you have earned so far and can expect by the end of the cycle, each client (full or half rate, until when, what they paid and what you earn from them, what they owe), each order's rate, subscription payments and every past cycle.",
        ],
        tip: "Commission is worked out on the 10th. Tap Withdraw in My commission to request it. You get an email when it has been paid." },
      { id: "bring", title: "Bringing clients", href: "/staff/prices",
        body: ["Use Prices and calculator to show a client what they will pay. Then send them to the hub with their clothes."],
        points: [
          "The client must give the secretary your name. That links them to you for 12 months, on every order.",
          "Clothes count once the client has paid. Call clients who still owe: your commission waits for their payment.",
        ] },
      { id: "jobs", title: "My jobs", href: "/staff/jobs",
        body: ["Your assigned pickups and deliveries. Open a job for the map, the customer's phone and the steps."],
        tip: "You only get jobs after checking in to your shift." },
      { id: "pickup", title: "Doing a pickup", href: "/staff/jobs", always: true,
        body: ["At the door, follow the steps in the job."],
        points: [
          "Show the customer the pickup code on your phone. They enter it on their side.",
          "Count the clothes by category, reading each line out loud while the customer watches.",
          "Send the bill. The customer checks it on their phone, accepts it and pays online.",
          "Leave only once it shows paid. Bring the bag straight to the hub.",
        ],
        tip: "Never collect cash. If something is wrong, withdraw the bill and correct it." },
      { id: "quickorder", title: "Quick orders are switched off", href: "/staff/quick-order", always: true,
        body: ["You can no longer take clothes in the field. Clients bring their clothes to the hub and give the secretary your name. The Quick order page still lists any older quick orders that are waiting for payment."] },
      { id: "delivery", title: "Doing a delivery", href: "/staff/jobs", always: true,
        body: ["Take the clean clothes to the customer."],
        points: ["Show the delivery code. The customer enters it to confirm they have the clothes.", "The delivery fare is already paid, including for quick orders. Do not collect any money."] },
      { id: "failed", title: "When you cannot finish", href: "/staff/jobs", always: true,
        body: ["Call the customer first. If you still cannot do the job, log what happened: not answering, not at the address, cannot find the address, or no longer wants it."],
        points: ["For a failed delivery, bring the bag back to the hub. The office arranges another try."] },
      { id: "referrals", title: "Referrals", href: "/staff/referrals",
        body: ["Invite customers to LaundryPoint and follow each invitation through signup and orders. You can resend an invitation a limited number of times."] },
      { id: "commissions", title: "My commissions", href: "/staff/commissions",
        body: ["Commission is earned only after eligible service payments succeed. Transport fares and refunds do not count. Ask for a withdrawal once your bank details are in My details."] },
    ],
  },
  {
    id: "washer", title: "Washing and shelves", roles: ["washer"],
    summary: "Working the wash queue and keeping shelves right.",
    steps: [
      { id: "hub", title: "Wash queue", href: "/staff/hub",
        body: ["Every order in the hub."],
        points: ["Received, not started: start washing.", "Being washed: when folded and packed, mark it ready.", "Always say which shelf you put it on."] },
      { id: "shelves", title: "Shelf map", href: "/staff/shelves",
        body: ["Where each ready order sits. Red means it has waited over 2 days. Tell the office so they can call the customer."] },
    ],
  },
  {
    id: "cleaning-office", title: "Cleaning: office", roles: ["scheduler", "secretary", "cashier", "inspector", "admin", "super_admin"],
    summary: "Requests, inspections, quotes, the board, plans, problems, bills and settings.",
    steps: [
      { id: "requests", title: "Cleaning requests", href: "/staff/cleaning",
        body: ["Every cleaning request from the website, phone and walk-ins."],
        points: ["Call each new request within the hour, then mark it as called.", "New request (phone or walk-in) adds one for a caller."] },
      { id: "request", title: "Working a request", href: "/staff/cleaning", always: true,
        body: ["Open a request and work down the page."],
        points: [
          "Link the customer account and pin the exact address on the map.",
          "Book an inspection visit (₦3,000 to ₦7,000 by distance, or skip the fee with a reason), or quote from photos.",
          "After the visit, record water, power, access and photos.",
          "Build the quote: rooms, add-ons, condition, one-off or monthly plan. The price updates as you go.",
          "Save and send. A changed price goes to admin for approval first.",
        ],
        tip: "The customer picks a day and pays online, or pays you at the desk." },
      { id: "board", title: "Cleaning board", href: "/staff/cleaning/board",
        body: ["The week's visits and inspections, with how full each day is."],
        points: ["Every paid visit needs a crew lead by the day before.", "Set a start time to tell the customer when to expect the crew.", "Move or cancel a visit only after agreeing with the customer."] },
      { id: "plans", title: "Cleaning plans", href: "/staff/cleaning/plans",
        body: ["Every monthly cleaning plan: next visit, visits used and renewal status. Renewal bills go out 3 days before a plan ends."] },
      { id: "issues", title: "Cleaning issues", href: "/staff/cleaning/issues",
        body: ["Complaints and damage reports. Call the customer the same day and compare before and after photos.", "Book a free re-clean, pay compensation, or close it with what was agreed."] },
      { id: "bills", title: "Cleaning bills", href: "/staff/cleaning/invoices",
        body: ["Unpaid cleaning bills. Record a desk payment only when the money is in our account or cash is in hand."],
        tip: "A booking bill holds the day for 30 minutes. If that has passed, check the board before confirming." },
      { id: "settings", title: "Cleaning settings", href: "/staff/cleaning/settings",
        body: ["Crew working days, best days per area, the rate card, plans and booking rules."],
        points: ["Set every cleaner's working days: they decide which days customers can book."] },
    ],
  },
  {
    id: "cleaning-crew", title: "Cleaning: crew", roles: ["cleaning_lead", "cleaner"],
    summary: "Your cleaning jobs from arrival to sign-off.",
    steps: [
      { id: "jobs", title: "My cleaning jobs", href: "/staff/cleaning/jobs",
        body: ["Today's and tomorrow's jobs, with the address, directions, water and access notes, and the crew."] },
      { id: "start", title: "Starting a job", href: "/staff/cleaning/jobs", always: true,
        body: ["The crew lead runs the job on their phone."],
        points: ["Tap We are on the way when you leave.", "At the door, ask the customer for their arrival code and enter it to start.", "If there is an unpaid balance, do not start. Ask them to pay in the app."] },
      { id: "work", title: "During the job", href: "/staff/cleaning/jobs", always: true,
        body: ["Take before photos, tick the checklist as you go, then take after photos."],
        points: ["Found extra work? Send it to the customer to approve. Do not start it until they approve.", "Something broken or unsafe? Report a problem straight away."] },
      { id: "finish", title: "Finishing", href: "/staff/cleaning/jobs", always: true,
        body: ["Walk round with the customer. If they are happy, ask for their completion code and finish. If they are not home, finish without a code; they sign off in the app."],
        tip: "Never ask a customer for cash." },
    ],
  },
  {
    id: "admin", title: "Admin tools", roles: ["admin", "super_admin"],
    summary: "Speed, free transport, reports, guide progress and the super admin area.",
    steps: [
      { id: "speed", title: "Speed analytics", href: "/staff/speed",
        body: ["How fast agents reach customers against the target, and how long clothes take to come back, instant versus standard."] },
      { id: "transport", title: "Free transport", href: "/staff/transport",
        body: ["Make laundry pickup and delivery free for everyone, an area, a plan or one customer, for a set time. You can also waive transport on a single unpaid order."] },
      { id: "cleaning-report", title: "Cleaning report", href: "/staff/cleaning/report",
        body: ["Cleaning money, quotes won, ratings and crew pay for any period."] },
      { id: "progress", title: "Guide progress", href: "/staff/guide/progress",
        body: ["See which staff have finished the guide chapters for their job."] },
      { id: "superadmin", title: "Super admin area", href: "/admin",
        body: ["Money, profit and salaries, staff suggestions, needs attention, staff and roles, prices, zones, payments and settings."],
        points: [
          "Profit and salaries: when a cycle ends (on the 10th), approve or reject its pending expenses, close it, then pay each person their take-home amount and tap Paid next to their name (or Mark everyone paid). Closing emails every salaried staff member; each Paid records that person's savings and tells them their savings total. Marketing agent commission for the cycle can be paid from the same page.",
          "The Overview shows exactly what staff see in Company money.",
          "Marketing agent pay: commission due for each agent after the 10th. Mark each one paid with the transfer reference.",
        ] },
    ],
  },
];

export function chaptersFor(roles: string[]): GuideChapter[] {
  return STAFF_CHAPTERS.filter((c) => c.roles === "all" || c.roles.some((r) => roles.includes(r)));
}

// Steps this person can use: menu pages they can open, plus steps marked always.
export function visibleSteps(steps: GuideStep[], hrefs: string[]): GuideStep[] {
  const set = new Set(hrefs);
  return steps.filter((s) => s.always || !s.href || set.has(s.href) || (s.alt ?? []).some((a) => set.has(a)));
}

export type StepProgress = { status?: "in_progress" | "done" | "dismissed"; step?: number; seen?: string[]; skipped?: string[] };
export type StaffProgress = { chapters?: Record<string, StepProgress>; welcomed?: boolean };
