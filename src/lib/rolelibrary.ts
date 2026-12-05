/**
 * "Expand this job" (owner, 5 Dec 2026: "make the unhireable hireable"). A first job entered as "arcade member,
 * iPlay America, Freehold NJ — worked in an arcade, helped members, got paid" becomes a resume entry an employer
 * reads: a standard title, the duties that kind of job carries, the skills it builds.
 *
 * What this knows: the usual duties of about thirty kinds of first and entry-level jobs, the well-known employers
 * where people hold them, and the words that point to each. It reads the person's own title and words first, then
 * the employer, then what research says the employer is (expand.functions.ts: Wikipedia, free, no key).
 *
 * What it never does: decide what the person did. Every duty is a suggestion the person keeps or unticks before it
 * is saved (experience-block.tsx); nothing reaches a resume or an application until they save it as theirs. Pure.
 */

export type RoleFamily = {
  id: string;
  /** What this kind of job is, for the person ("Arcade and amusement"). */
  label: string;
  /** The standard titles, the most common first. */
  titles: string[];
  /** Words in a title (or the person's own description) that point to this kind of job. */
  title: RegExp;
  /** Employers known for this kind of job, or words in what research says an employer is. */
  employer: RegExp;
  /** Resume lines, each beginning with an action word. "{employer}" is the employer's name, where it reads well. */
  duties: string[];
  skills: string[];
};

export const FAMILIES: RoleFamily[] = [
  {
    id: "amusement",
    label: "Arcade and amusement",
    titles: ["Arcade Attendant", "Game Room Attendant", "Guest Services Associate", "Amusement Attendant"],
    title: /\b(arcade|game ?room|games? attendant|amusement|attractions?|rides?|redemption|prize|fun ?center|party (host|attendant)|birthday host|bowling|laser ?tag|go[- ]?karts?|trampoline|escape room)\b/i,
    employer: /\b(i ?play america|dave (&|and) buster'?s|chuck e\.? cheese|round ?1|main event|six flags|funplex|sky ?zone|urban air|launch trampoline|altitude trampoline|bowlero|lucky strike|topgolf|great wolf|family entertainment|amusement|arcade|fun center|indoor (park|play)|theme park|water ?park|boardwalk|adventure park)\b/i,
    duties: [
      "Welcomed guests at {employer}, explained game cards, pricing and promotions, and answered questions",
      "Loaded and sold game cards and processed cash and card payments accurately at the register",
      "Monitored the game floor and kept games, attractions and play areas clean, safe and in working order",
      "Reported faulty games to maintenance, cleared jams and restocked ticket dispensers to keep games running",
      "Ran the prize redemption counter: counted tickets, helped guests choose prizes and kept prize stock organized",
      "Helped set up and run birthday parties and group events, supporting party hosts and families",
      "Handled guest concerns calmly and politely, and brought in a manager when a situation needed one",
      "Followed safety rules and opening and closing procedures, including cleaning and closing down the floor",
    ],
    skills: ["Customer service", "Cash handling", "Point-of-sale (POS) systems", "Guest relations", "Safety procedures", "Teamwork", "Problem solving"],
  },
  {
    id: "fastfood",
    label: "Fast food and quick service",
    titles: ["Crew Member", "Team Member", "Cashier / Crew Member", "Food Service Worker"],
    title: /\b(crew( member)?|fast food|drive[- ]?thru|quick service|fry cook|sandwich artist|food service|counter (staff|attendant)|order taker)\b/i,
    employer: /\b(mcdonald'?s|burger king|wendy'?s|chick[- ]?fil[- ]?a|taco bell|kfc|popeyes|subway|chipotle|five guys|shake shack|jersey mike'?s|jimmy john'?s|arby'?s|sonic|white castle|dairy queen|domino'?s|pizza hut|papa john'?s|little caesars|panda express|qdoba|wingstop|raising cane'?s|in-n-out|culver'?s|checkers|fast food|quick[- ]service restaurant)\b/i,
    duties: [
      "Took customer orders at the counter and drive-thru and handled cash and card payments accurately",
      "Prepared food and drinks to {employer}'s recipes and food-safety standards during busy rushes",
      "Kept the dining area, kitchen and prep stations clean and stocked throughout each shift",
      "Worked quickly as part of a team to keep order times low and orders correct",
      "Greeted customers in a friendly way and resolved order issues on the spot",
      "Followed food-safety, cleanliness and opening and closing procedures",
      "Restocked supplies and helped receive and put away deliveries",
    ],
    skills: ["Customer service", "Food safety", "Cash handling", "POS systems", "Working under pressure", "Teamwork", "Time management"],
  },
  {
    id: "barista",
    label: "Coffee shop and café",
    titles: ["Barista", "Café Associate", "Shift Lead (Café)"],
    title: /\b(barista|coffee|caf[eé]|espresso|tea shop|bubble tea|smoothie)\b/i,
    employer: /\b(starbucks|dunkin'?|panera|tim hortons|peet'?s|dutch bros|caribou coffee|jamba|smoothie king|coffee (shop|house|chain)|caf[eé])\b/i,
    duties: [
      "Prepared espresso drinks, coffee and specialty beverages to recipe and to each customer's order",
      "Took orders and handled cash and card payments, including mobile and drive-thru orders",
      "Greeted regulars and new customers warmly and made recommendations from the menu",
      "Kept the bar, equipment and seating area clean and stocked through busy rushes",
      "Followed food-safety standards and opening and closing procedures",
      "Worked with the team to keep wait times short during peak hours",
    ],
    skills: ["Customer service", "Beverage preparation", "Cash handling", "POS systems", "Food safety", "Teamwork", "Multitasking"],
  },
  {
    id: "server",
    label: "Restaurant service",
    titles: ["Server", "Food Server", "Waiter / Waitress"],
    title: /\b(server|waiter|waitress|waitstaff|wait staff|food runner|banquet server)\b/i,
    employer: /\b(applebee'?s|olive garden|chili'?s|ihop|denny'?s|red robin|buffalo wild wings|outback|texas roadhouse|tgi fridays|cheesecake factory|diner|restaurant|bistro|grill|steakhouse|tavern)\b/i,
    duties: [
      "Greeted guests, presented the menu and took accurate food and drink orders",
      "Served food and drinks promptly and checked back to make sure guests had what they needed",
      "Processed payments and split checks accurately at the end of each meal",
      "Worked closely with the kitchen and other servers to keep service smooth on busy nights",
      "Kept tables, stations and the dining room clean, set and stocked",
      "Answered questions about the menu and handled special requests and complaints politely",
    ],
    skills: ["Customer service", "Order accuracy", "Cash handling", "POS systems", "Teamwork", "Communication", "Multitasking"],
  },
  {
    id: "host",
    label: "Restaurant host",
    titles: ["Host / Hostess", "Restaurant Host", "Front of House Associate"],
    title: /\b(host(ess)?|greeter|front of house)\b/i,
    employer: /$^/,
    duties: [
      "Greeted guests at the door and managed the waitlist and reservations",
      "Seated guests and balanced tables across servers' sections to keep service even",
      "Answered the phone, took reservations and to-go orders, and answered questions",
      "Kept the entrance, menus and waiting area clean and organized",
      "Helped bus and reset tables during busy periods",
    ],
    skills: ["Customer service", "Communication", "Organization", "Teamwork", "Phone etiquette"],
  },
  {
    id: "kitchen",
    label: "Kitchen and dishwashing",
    titles: ["Dishwasher", "Kitchen Helper", "Busser", "Prep Cook", "Line Cook"],
    title: /\b(dish ?washer|dishwasher|bus ?(boy|ser|ser)|busser|kitchen (helper|porter|assistant|staff)|prep cook|line cook|cook|kitchen)\b/i,
    employer: /$^/,
    duties: [
      "Washed and sanitized dishes, cookware and utensils and kept them ready for service",
      "Prepped ingredients by washing, chopping and portioning to the kitchen's standards",
      "Cleared and reset tables quickly so new guests could be seated",
      "Kept the kitchen, floors and storage areas clean and safe, and took out trash and recycling",
      "Put away deliveries and rotated stock so the oldest product was used first",
      "Followed food-safety and sanitation rules at every step",
    ],
    skills: ["Food safety", "Sanitation", "Food preparation", "Working under pressure", "Teamwork", "Reliability"],
  },
  {
    id: "cashier",
    label: "Cashier",
    titles: ["Cashier", "Front End Associate", "Checkout Associate"],
    title: /\b(cashier|check ?out|register|front end|till)\b/i,
    employer: /$^/,
    duties: [
      "Rang up purchases quickly and accurately and handled cash, card and mobile payments",
      "Counted the register drawer at the start and end of each shift and kept it balanced",
      "Greeted customers, answered questions and helped find products",
      "Processed returns and exchanges following store policy",
      "Bagged purchases carefully and kept the checkout area clean and stocked",
      "Promoted store rewards programs and current offers at checkout",
    ],
    skills: ["Cash handling", "POS systems", "Customer service", "Accuracy", "Communication", "Teamwork"],
  },
  {
    id: "retail",
    label: "Retail sales",
    titles: ["Sales Associate", "Retail Associate", "Store Associate", "Team Member"],
    title: /\b(sales (associate|floor|clerk|rep)|retail|store (associate|clerk)|shop assistant|team member|associate)\b/i,
    employer: /\b(target|walmart|kohl'?s|macy'?s|tj ?maxx|marshalls|homegoods|ross|burlington|best buy|home depot|lowe'?s|staples|gamestop|old navy|gap|h ?& ?m|zara|forever 21|american eagle|aeropostale|hollister|foot locker|dick'?s sporting|ulta|sephora|cvs|walgreens|rite aid|dollar (tree|general)|five below|bath (&|and) body|barnes (&|and) noble|michaels|hobby lobby|petsmart|petco|ikea|costco|bj'?s|sam'?s club|retail(er)?|department store|clothing store|outlet)\b/i,
    duties: [
      "Helped customers find products, answered questions and made recommendations to complete their purchases",
      "Kept the sales floor clean, organized and fully stocked, and set up displays and price signs",
      "Rang up sales and handled returns and exchanges at the register",
      "Unloaded shipments and restocked shelves so products were easy to find",
      "Met customers with a friendly, helpful attitude that brought them back to {employer}",
      "Worked with the team on store resets, inventory counts and closing duties",
    ],
    skills: ["Customer service", "Sales", "Merchandising", "Cash handling", "POS systems", "Inventory", "Teamwork"],
  },
  {
    id: "stock",
    label: "Stock and merchandising",
    titles: ["Stock Associate", "Merchandise Associate", "Inventory Associate", "Overnight Stocker"],
    title: /\b(stock(er|ing)?|merchandis\w*|inventory|replenish\w*|overnight|receiving|shelf|shelves|freight)\b/i,
    employer: /$^/,
    duties: [
      "Unloaded trucks and received shipments, checking items against packing lists",
      "Stocked shelves and rotated products so the freshest stock was used first",
      "Kept the stockroom and sales floor organized, clean and safe",
      "Took part in inventory counts and flagged missing or damaged products",
      "Set up displays and price changes following store plans",
      "Used handheld scanners to track stock and find products",
    ],
    skills: ["Inventory management", "Organization", "Attention to detail", "Physical stamina", "Teamwork", "Scanner equipment"],
  },
  {
    id: "grocery",
    label: "Grocery store",
    titles: ["Grocery Clerk", "Courtesy Clerk", "Deli Clerk", "Bakery Clerk", "Produce Clerk"],
    title: /\b(grocery|bagger|courtesy clerk|deli|bakery|produce|meat (dept|department|clerk)|seafood|cart attendant|cart pusher)\b/i,
    employer: /\b(shoprite|stop (&|and) shop|acme markets?|wegmans|whole foods|trader joe'?s|aldi|lidl|kroger|publix|giant( food)?|food lion|safeway|h-?e-?b|weis|foodtown|key food|c-?town|grocery|supermarket)\b/i,
    duties: [
      "Helped customers find products and answered questions about the store and its items",
      "Bagged groceries carefully and helped customers carry orders to their cars",
      "Stocked shelves, faced products and rotated stock to keep departments full and fresh",
      "Prepared and served food at the deli or bakery counter following food-safety rules",
      "Gathered carts and kept the entrance and parking lot clean and safe",
      "Kept the department clean and organized through each shift",
    ],
    skills: ["Customer service", "Food safety", "Stocking", "Teamwork", "Attention to detail", "Reliability"],
  },
  {
    id: "warehouse",
    label: "Warehouse",
    titles: ["Warehouse Associate", "Picker / Packer", "Package Handler", "Material Handler"],
    title: /\b(warehouse|picker|packer|pick(ing)? ?(and|&) ?pack|package handler|material handler|loader|unloader|fulfil?l?ment|shipping|forklift|order selector|dock)\b/i,
    employer: /\b(amazon|ups|fedex|dhl|usps|target distribution|walmart distribution|xpo|ryder|gxo|distribution center|fulfil?l?ment center|warehouse|logistics)\b/i,
    duties: [
      "Picked, packed and labeled customer orders accurately to meet daily targets",
      "Loaded and unloaded trucks and moved product safely with hand trucks and pallet jacks",
      "Scanned and tracked items with handheld scanners to keep inventory accurate",
      "Kept work areas clean, organized and free of hazards",
      "Followed safety rules and lifting procedures on every shift",
      "Worked with the team to meet shipping deadlines during busy periods",
    ],
    skills: ["Order picking and packing", "Inventory scanning", "Safety procedures", "Physical stamina", "Attention to detail", "Teamwork"],
  },
  {
    id: "driver",
    label: "Delivery driving",
    titles: ["Delivery Driver", "Courier", "Driver"],
    title: /\b(driver|delivery|courier|deliver(ed|ing)? (food|packages|orders))\b/i,
    employer: /\b(doordash|uber ?eats|grubhub|instacart|postmates|gopuff|amazon flex|domino'?s|pizza)\b/i,
    duties: [
      "Delivered orders to customers on time across the local area",
      "Planned efficient routes and kept customers updated on arrival times",
      "Checked orders for accuracy before leaving and handled payments where needed",
      "Kept a clean driving record and followed all traffic and safety laws",
      "Represented the business with friendly, professional service at every delivery",
    ],
    skills: ["Time management", "Route planning", "Customer service", "Safe driving", "Reliability", "Navigation apps"],
  },
  {
    id: "landscaping",
    label: "Landscaping and lawn care",
    titles: ["Landscaping Crew Member", "Lawn Care Technician", "Groundskeeper"],
    title: /\b(landscap\w*|lawn|mow(ing|er)?|grounds(keep\w*)?|garden(er|ing)?|yard work|snow (removal|plow\w*)|tree (service|trimming))\b/i,
    employer: /\b(landscap\w*|lawn|grounds|garden center|nursery|tree service)\b/i,
    duties: [
      "Mowed, edged and trimmed lawns to a clean, professional standard",
      "Planted flowers and shrubs, spread mulch and kept beds weeded",
      "Raked leaves, cleaned up properties and hauled away debris",
      "Operated and cared for mowers, trimmers and blowers safely",
      "Cleared snow and salted walkways in winter",
      "Worked as part of a crew to finish jobs on schedule",
    ],
    skills: ["Equipment operation", "Physical stamina", "Attention to detail", "Teamwork", "Reliability", "Safety"],
  },
  {
    id: "childcare",
    label: "Childcare",
    titles: ["Babysitter", "Childcare Provider", "Nanny", "Daycare Assistant"],
    title: /\b(babysit\w*|babysat|nanny|child ?care|daycare|day care|au pair|watched (kids|children))\b/i,
    employer: /\b(daycare|child ?care|kindercare|bright horizons|learning center|preschool)\b/i,
    duties: [
      "Cared for children of different ages, keeping them safe, fed and engaged",
      "Planned games, crafts and outdoor activities suited to each child's age",
      "Helped with homework, bedtime routines and meals",
      "Followed parents' instructions and kept them updated on how the day went",
      "Stayed calm and responsible in emergencies and followed safety rules",
    ],
    skills: ["Child safety", "Responsibility", "Patience", "Communication", "Organization", "Trustworthiness"],
  },
  {
    id: "camp",
    label: "Camp and youth programs",
    titles: ["Camp Counselor", "Youth Program Assistant", "Recreation Aide"],
    title: /\b(camp|counsel(l)?or|youth (program|leader|worker)|recreation (aide|assistant|leader)|after[- ]?school)\b/i,
    employer: /\b(ymca|y\.m\.c\.a|boys (&|and) girls club|day camp|summer camp|recreation (department|center)|parks (and|&) rec)\b/i,
    duties: [
      "Led groups of campers through daily activities, sports, games and crafts",
      "Kept campers safe and accounted for at all times, following safety rules",
      "Planned and ran activities that kept every camper included and engaged",
      "Helped resolve disagreements between campers calmly and fairly",
      "Communicated with parents and staff about campers' needs and progress",
    ],
    skills: ["Leadership", "Child safety", "Communication", "Activity planning", "Teamwork", "Conflict resolution"],
  },
  {
    id: "lifeguard",
    label: "Lifeguard and aquatics",
    titles: ["Lifeguard", "Swim Instructor", "Pool Attendant"],
    title: /\b(life ?guard|swim (instructor|coach|teacher)|pool (attendant|staff)|aquatics?)\b/i,
    employer: /\b(swim club|aquatic center|pool|beach patrol)\b/i,
    duties: [
      "Watched swimmers closely and enforced pool rules to prevent accidents",
      "Responded to emergencies with rescue, first aid and CPR training",
      "Checked water quality and kept the pool deck clean and safe",
      "Taught swimming skills to children and beginners",
      "Communicated clearly with guests, parents and fellow guards",
    ],
    skills: ["Water safety", "First aid and CPR", "Attention to detail", "Responsibility", "Communication", "Teamwork"],
  },
  {
    id: "tutor",
    label: "Tutoring and teaching help",
    titles: ["Tutor", "Teaching Assistant", "Peer Mentor"],
    title: /\b(tutor\w*|teaching assistant|teacher'?s aide|classroom aide|peer mentor|mentor)\b/i,
    employer: /\b(kumon|mathnasium|sylvan|huntington learning|tutoring|learning center|school district|high school|middle school|elementary)\b/i,
    duties: [
      "Helped students understand subjects and complete homework one-on-one and in small groups",
      "Explained difficult ideas in simple steps and checked understanding",
      "Tracked students' progress and shared updates with teachers and parents",
      "Prepared practice materials and kept sessions organized",
      "Encouraged students and built their confidence",
    ],
    skills: ["Communication", "Patience", "Subject knowledge", "Organization", "Mentoring"],
  },
  {
    id: "frontdesk",
    label: "Front desk and office",
    titles: ["Receptionist", "Front Desk Associate", "Office Assistant", "Administrative Assistant"],
    title: /\b(reception\w*|front desk|office (assistant|aide|clerk)|administrative|admin assistant|clerical|data entry|file clerk)\b/i,
    employer: /\b(office|clinic|dental|medical|law firm|real estate|insurance agency|hotel|marriott|hilton|hyatt|holiday inn)\b/i,
    duties: [
      "Greeted visitors and customers and directed them to the right person",
      "Answered phones, took messages and scheduled appointments",
      "Entered data, filed documents and kept records organized and accurate",
      "Handled emails and mail and helped staff with day-to-day office tasks",
      "Kept the front desk and reception area clean and welcoming",
    ],
    skills: ["Customer service", "Phone etiquette", "Scheduling", "Data entry", "Microsoft Office", "Organization"],
  },
  {
    id: "callcenter",
    label: "Customer service and call center",
    titles: ["Customer Service Representative", "Call Center Representative", "Customer Support Associate"],
    title: /\b(customer (service|support|care)|call center|call centre|support rep|help ?desk|phone (rep|agent))\b/i,
    employer: /\b(call center|contact center|customer care)\b/i,
    duties: [
      "Answered customer calls, chats and emails and resolved questions on the first contact",
      "Looked up accounts, orders and billing in the company's systems",
      "Calmed frustrated customers and found solutions that kept them satisfied",
      "Documented every interaction accurately in the customer records system",
      "Met call-quality and response-time goals",
    ],
    skills: ["Customer service", "Communication", "Problem solving", "Computer skills", "Patience", "Typing"],
  },
  {
    id: "cleaning",
    label: "Cleaning and custodial",
    titles: ["Custodian", "Janitor", "Housekeeper", "Cleaner", "Porter"],
    title: /\b(janitor\w*|custodi\w*|clean(er|ing)|housekeep\w*|maid|porter|sanitation)\b/i,
    employer: /\b(cleaning (service|company)|janitorial|housekeeping|abm|aramark|sodexo)\b/i,
    duties: [
      "Cleaned and sanitized rooms, restrooms and common areas to a high standard",
      "Swept, mopped, vacuumed and took out trash and recycling",
      "Restocked supplies such as paper products and soap",
      "Used cleaning chemicals and equipment safely and correctly",
      "Reported maintenance issues and safety hazards to supervisors",
    ],
    skills: ["Sanitation", "Attention to detail", "Time management", "Safety", "Reliability", "Working independently"],
  },
  {
    id: "theater",
    label: "Movie theater",
    titles: ["Theater Crew Member", "Usher", "Concessions Attendant"],
    title: /\b(usher|theat(er|re) (crew|staff|attendant)|concession\w*|box office|projection)\b/i,
    employer: /\b(amc|regal|cinemark|movie theat(er|re)|cinema|showcase|bow tie)\b/i,
    duties: [
      "Sold tickets and concessions and handled cash and card payments",
      "Prepared popcorn, drinks and snacks following food-safety standards",
      "Checked tickets, directed guests to their theaters and answered questions",
      "Cleaned theaters between showings so each was ready on time",
      "Kept the lobby and concession stand clean and stocked",
    ],
    skills: ["Customer service", "Cash handling", "Food safety", "Teamwork", "Time management"],
  },
  {
    id: "fitness",
    label: "Gym and fitness",
    titles: ["Front Desk Associate (Gym)", "Fitness Center Attendant", "Membership Associate"],
    title: /\b(gym|fitness|membership (associate|rep)|club (attendant|associate))\b/i,
    employer: /\b(planet fitness|la fitness|crunch|24 hour fitness|anytime fitness|blink fitness|equinox|orangetheory|retro fitness|gym|fitness center)\b/i,
    duties: [
      "Checked in members, answered questions and gave tours to new visitors",
      "Signed up new members and explained membership options",
      "Kept equipment, locker rooms and workout areas clean and in order",
      "Reported broken equipment and safety issues to management",
      "Created a friendly, welcoming atmosphere for every member",
    ],
    skills: ["Customer service", "Sales", "Communication", "Cleanliness", "Teamwork"],
  },
  {
    id: "valet",
    label: "Parking and valet",
    titles: ["Valet Attendant", "Parking Attendant"],
    title: /\b(valet|parking (attendant|lot)|car park|lot attendant)\b/i,
    employer: /\b(valet|parking)\b/i,
    duties: [
      "Greeted guests, parked and returned vehicles quickly and safely",
      "Kept track of keys and tickets so every car was returned to the right person",
      "Directed traffic in the lot and kept the area organized",
      "Collected parking payments and answered questions",
    ],
    skills: ["Customer service", "Safe driving", "Organization", "Responsibility", "Time management"],
  },
  {
    id: "construction",
    label: "Construction and labor",
    titles: ["General Laborer", "Construction Helper", "Apprentice"],
    title: /\b(labou?rer|construction|helper|apprentice|carpentry|painter|roofing|demolition|handyman)\b/i,
    employer: /\b(construction|contracting|contractor|builders?|roofing|painting|plumbing|electric(al)?)\b/i,
    duties: [
      "Helped skilled tradespeople on job sites by carrying materials and preparing work areas",
      "Used hand and power tools safely under supervision",
      "Loaded and unloaded materials and kept the site clean and organized",
      "Followed safety rules and wore protective equipment at all times",
      "Learned new skills on the job and took direction well",
    ],
    skills: ["Tool use", "Physical stamina", "Job-site safety", "Teamwork", "Following directions", "Reliability"],
  },
  {
    id: "moving",
    label: "Moving",
    titles: ["Mover", "Moving Helper"],
    title: /\b(mover|moving (helper|crew)|furniture (delivery|assembly))\b/i,
    employer: /\b(two men and a truck|u-?haul|moving company|movers)\b/i,
    duties: [
      "Packed, wrapped and loaded furniture and boxes carefully to prevent damage",
      "Carried heavy items safely using dollies and proper lifting",
      "Unloaded and placed items where customers wanted them",
      "Worked as a team to finish moves on schedule",
    ],
    skills: ["Physical stamina", "Teamwork", "Care with property", "Customer service", "Time management"],
  },
  {
    id: "petcare",
    label: "Pet care",
    titles: ["Pet Care Associate", "Dog Walker", "Kennel Assistant"],
    title: /\b(dog walk\w*|pet (sit\w*|care)|kennel|groom(er|ing)|animal care|vet(erinary)? assistant)\b/i,
    employer: /\b(petsmart|petco|banfield|rover|wag!?|kennel|animal hospital|veterinary|pet resort)\b/i,
    duties: [
      "Fed, walked and played with dogs and other pets on a set schedule",
      "Cleaned kennels and living areas and kept them safe and sanitary",
      "Watched animals for signs of illness or stress and reported concerns",
      "Gave owners friendly updates about their pets",
    ],
    skills: ["Animal care", "Responsibility", "Attention to detail", "Customer service", "Reliability"],
  },
  {
    id: "carwash",
    label: "Car wash and detailing",
    titles: ["Car Wash Attendant", "Auto Detailer"],
    title: /\b(car wash|detail(er|ing)|auto (detail|prep)|lot porter)\b/i,
    employer: /\b(car wash|auto spa|detailing)\b/i,
    duties: [
      "Washed, dried and detailed vehicles inside and out to a high standard",
      "Guided cars onto the wash line and operated equipment safely",
      "Sold wash packages and explained options to customers",
      "Kept the wash area clean and equipment stocked",
    ],
    skills: ["Attention to detail", "Customer service", "Equipment operation", "Teamwork", "Physical stamina"],
  },
  {
    id: "security",
    label: "Security",
    titles: ["Security Officer", "Security Guard"],
    title: /\b(security (guard|officer)|loss prevention|bouncer|door (staff|supervisor))\b/i,
    employer: /\b(allied universal|securitas|g4s|security)\b/i,
    duties: [
      "Patrolled the property and monitored entrances to keep people and property safe",
      "Checked IDs and helped visitors find their way",
      "Wrote clear reports of incidents and unusual activity",
      "Responded calmly to emergencies and contacted authorities when needed",
    ],
    skills: ["Observation", "Communication", "Report writing", "Responsibility", "Calm under pressure"],
  },
  {
    id: "volunteer",
    label: "Volunteer work",
    titles: ["Volunteer"],
    title: /\bvolunteer\w*\b/i,
    employer: /\b(food bank|food pantry|shelter|habitat for humanity|red cross|church|nonprofit|non-profit|charity)\b/i,
    duties: [
      "Helped the {employer} team serve the community, showing up reliably for every shift",
      "Sorted and handed out donations and supplies",
      "Welcomed and assisted visitors with kindness and respect",
      "Helped set up, run and clean up community events",
    ],
    skills: ["Community service", "Teamwork", "Reliability", "Communication", "Organization"],
  },
];

/** A job nothing above recognizes: duties any first job carries. */
export const GENERAL: RoleFamily = {
  id: "general",
  label: "General",
  titles: [],
  title: /$^/,
  employer: /$^/,
  duties: [
    "Showed up reliably for every scheduled shift and followed workplace procedures",
    "Helped customers and coworkers with a positive, respectful attitude",
    "Kept work areas clean, organized and safe",
    "Learned new tasks quickly and took direction from supervisors",
    "Worked as part of a team to get the job done on busy days",
  ],
  skills: ["Customer service", "Teamwork", "Reliability", "Communication", "Time management"],
};

export type Expansion = {
  family: string;
  familyLabel: string;
  /** The title to suggest, where the one typed is not already a standard one; and others that fit. */
  suggestedTitle: string | null;
  titleOptions: string[];
  duties: string[];
  skills: string[];
  /** How the kind of job was told ("your title", "the employer", "what the employer is", "your own words", "general"). */
  basis: string;
  /** What the research said the employer is, where it said anything. */
  about: string | null;
};

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
const cap = (s: string) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());

/** The duty with the employer's name put in, or with the phrase about the employer taken out where there is none. */
function withEmployer(duty: string, employer: string): string {
  if (!duty.includes("{employer}")) return duty;
  if (employer) return duty.replace(/\{employer\}/g, employer);
  return duty
    .replace(/ at \{employer\}/g, "")
    .replace(/ to \{employer\}'s /g, " to the ")
    .replace(/\{employer\}'s /g, "the ")
    .replace(/ the \{employer\} team/g, " the team")
    .replace(/ back to \{employer\}/g, " back")
    .replace(/\{employer\}/g, "the business");
}

/**
 * The kind of job, from (in order) the title typed, the person's own words about it, the employer's name, and what
 * research says the employer is. The title wins where it is specific; an employer known for one kind of job decides
 * a title as vague as "associate" or "team member".
 */
export function familyOf({ title = "", details = "", company = "", about = "" }: { title?: string; details?: string; company?: string; about?: string }): { family: RoleFamily; basis: string } {
  const t = clean(title);
  const vague = /^(team member|associate|staff|worker|employee|member|crew|helper|attendant|part[- ]time|seasonal|summer job|job)$/i.test(t);
  const byTitle = t && !vague ? FAMILIES.find((f) => f.title.test(t)) : undefined;
  // An employer the library knows decides a vague title ("team member at Target", "crew at McDonald's").
  const byEmployer = FAMILIES.find((f) => f.employer.test(clean(company)));
  if (byTitle && !(byEmployer && byTitle.id === "retail" && byEmployer.id !== "retail")) return { family: byTitle, basis: "your title" };
  if (byEmployer) return { family: byEmployer, basis: "the employer" };
  const byAbout = about ? FAMILIES.find((f) => f.employer.test(clean(about)) || f.title.test(clean(about))) : undefined;
  if (byAbout) return { family: byAbout, basis: "what the employer is" };
  const byWords = details ? FAMILIES.find((f) => f.title.test(clean(details))) : undefined;
  if (byWords) return { family: byWords, basis: "your own words" };
  if (vague && t) {
    const any = FAMILIES.find((f) => f.title.test(t));
    if (any) return { family: any, basis: "your title" };
  }
  return { family: GENERAL, basis: "general" };
}

/** Whether a title as typed is already one of the standard ones (then nothing is suggested in its place). */
function standardTitle(t: string, family: RoleFamily): boolean {
  const x = clean(t).toLowerCase();
  return !!x && family.titles.some((s) => s.toLowerCase() === x || s.toLowerCase().replace(/\s*\(.*\)$/, "") === x);
}

/** The suggestions for one job. Pure: nothing is saved here. */
export function expandRole({ title = "", company = "", details = "", about = "" }: { title?: string; company?: string; location?: string; details?: string; about?: string | null }): Expansion {
  const { family, basis } = familyOf({ title, details, company, about: about ?? "" });
  const employer = clean(company).replace(/\b(inc|llc|corp|co)\.?$/i, "").trim();
  const duties = family.duties.map((d) => withEmployer(d, employer));
  const typed = clean(title);
  const suggested: string | null = family.titles.length && !standardTitle(typed, family) ? (family.titles[0] ?? null) : null;
  return {
    family: family.id,
    familyLabel: family.label,
    suggestedTitle: suggested,
    titleOptions: family.titles,
    duties,
    skills: family.skills,
    basis,
    about: about ? clean(about) : null,
  };
}

/**
 * The details to save: the person's own words first where they say something a resume can use (a sentence of
 * five or more words that is not only "got paid"), then the duties they kept, one to a line.
 */
export function detailsWith(own: string, kept: string[]): string {
  const mine = clean(own);
  const usable = mine && mine.split(/\s+/).length >= 5 && !/^(worked|work)( (in|at) (an? )?\w+)?[,.]?\s*(helped \w+[,.]?\s*)?(got paid|paid)\.?$/i.test(mine);
  const lines = kept.map((d) => `- ${clean(d).replace(/[.;]+$/, "")}`);
  return [usable && !lines.some((l) => l.includes(mine)) ? mine : null, ...lines].filter(Boolean).join("\n");
}

export const titleCase = cap;
