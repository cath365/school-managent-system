/** Posters a school makes for Facebook, WhatsApp and Instagram. Names, wording and choices only: the drawing is in components/poster-draw.ts. */
import type { PosterIcon } from "./poster-icons";

export const POSTER_SIZES = {
  square: { label: "Square", hint: "Facebook and Instagram posts", w: 1080, h: 1080 },
  tall: { label: "Tall", hint: "Facebook and Instagram, fills more of the screen", w: 1080, h: 1350 },
  story: { label: "Status", hint: "WhatsApp status and stories", w: 1080, h: 1920 },
} as const;
export type PosterSize = keyof typeof POSTER_SIZES;

/** Colours. main and deep carry the design, gold is the accent, paper and ink are for the light designs, more is for confetti, flags and cloth. */
export type Palette = { label: string; main: string; deep: string; gold: string; paper: string; ink: string; more: string[] };
export const POSTER_PALETTES: Record<string, Palette> = {
  navy: { label: "Navy and gold", main: "#17386b", deep: "#0b1f45", gold: "#c99a37", paper: "#fbf8f1", ink: "#16213a", more: ["#c99a37", "#5b7fb8", "#e9d8a6", "#17386b"] },
  green: { label: "Green and gold", main: "#0b6b45", deep: "#053a25", gold: "#c99a37", paper: "#f9f7ef", ink: "#102a1e", more: ["#c99a37", "#3f9b6f", "#e9d8a6", "#0b6b45"] },
  burgundy: { label: "Burgundy and gold", main: "#7d1a34", deep: "#480b1b", gold: "#c99a37", paper: "#fbf6f0", ink: "#2c0f17", more: ["#c99a37", "#b8475f", "#ecd9b0", "#7d1a34"] },
  black: { label: "Black and gold", main: "#26262d", deep: "#0e0e12", gold: "#d4a843", paper: "#f7f3ea", ink: "#141418", more: ["#d4a843", "#8a7a55", "#efe3c2", "#26262d"] },
  purple: { label: "Royal purple", main: "#4d2c80", deep: "#2a1650", gold: "#cfa244", paper: "#faf7fc", ink: "#1f1535", more: ["#cfa244", "#8a63c4", "#eadff7", "#4d2c80"] },
  teal: { label: "Teal and coral", main: "#0c6270", deep: "#053a43", gold: "#e2725b", paper: "#f5faf9", ink: "#0d2a2f", more: ["#e2725b", "#f2b544", "#5fb3bd", "#0c6270"] },
  sky: { label: "Blue and orange", main: "#1a68b3", deep: "#0c3d73", gold: "#f39c28", paper: "#f5f9fd", ink: "#10243d", more: ["#f39c28", "#56a3e8", "#ffd166", "#1a68b3"] },
  zambia: { label: "Zambian flag", main: "#198a00", deep: "#0b4a00", gold: "#ef7d00", paper: "#fbfaf4", ink: "#10230c", more: ["#de2010", "#111111", "#ef7d00", "#198a00"] },
  christmas: { label: "Christmas", main: "#a4161a", deep: "#5e0b0e", gold: "#d4a843", paper: "#fbf7f0", ink: "#2a0d0e", more: ["#1b5e20", "#d4a843", "#e85d5d", "#ffffff"] },
  rose: { label: "Rose", main: "#9c2f58", deep: "#5c1532", gold: "#d9a05b", paper: "#fdf6f8", ink: "#2e0f1c", more: ["#d9a05b", "#e88aa9", "#f7d6e0", "#9c2f58"] },
  sunshine: { label: "Bright colours", main: "#1f7a8c", deep: "#0f4c5c", gold: "#ffb703", paper: "#fffaf0", ink: "#14323a", more: ["#fb8500", "#219ebc", "#e63946", "#8ac926", "#ffb703"] },
  earth: { label: "Earth and ochre", main: "#a0461d", deep: "#5a2410", gold: "#e0a72e", paper: "#fbf3e6", ink: "#2b160b", more: ["#2f5d50", "#e0a72e", "#1d1d1b", "#a0461d"] },
  slate: { label: "Slate and silver", main: "#344055", deep: "#1b2230", gold: "#9eabbf", paper: "#f4f6f9", ink: "#151b26", more: ["#9eabbf", "#5d6b82", "#dfe4ec", "#344055"] },
  memorial: { label: "Grey, for sad news", main: "#3b3f46", deep: "#1c1e22", gold: "#b9a27a", paper: "#f3f1ec", ink: "#1c1e22", more: ["#b9a27a", "#6b7079", "#e2ddd2", "#3b3f46"] },
};

/** Letter styles: a font for the big words, one for the flowing line and one for the rest. */
export type Lettering = { label: string; head: [string, number, boolean?]; accent: [string, number, boolean?]; body: [string, number]; caps?: boolean };
export const POSTER_TYPES: Record<string, Lettering> = {
  classic: { label: "Classic", head: ["Cinzel Variable", 700], accent: ["Great Vibes", 400], body: ["EB Garamond Variable", 500], caps: true },
  elegant: { label: "Elegant", head: ["Playfair Display Variable", 800], accent: ["Playfair Display Variable", 500, true], body: ["EB Garamond Variable", 500] },
  modern: { label: "Modern", head: ["Figtree Variable", 800], accent: ["Dancing Script Variable", 700], body: ["Figtree Variable", 500] },
  playful: { label: "Playful", head: ["Baloo 2 Variable", 800], accent: ["Baloo 2 Variable", 600], body: ["Baloo 2 Variable", 500] },
  traditional: { label: "Old English", head: ["UnifrakturCook", 700], accent: ["Great Vibes", 400], body: ["EB Garamond Variable", 500] },
};

/** The designs. photo: the design has a place for a picture of the school. */
export const POSTER_LAYOUTS: Record<string, { label: string; photo?: boolean }> = {
  frame: { label: "Gold frame" }, royal: { label: "Royal" }, photo: { label: "Photo and panel", photo: true }, arch: { label: "Arch window", photo: true },
  ring: { label: "Photo in a ring", photo: true }, ribbon: { label: "Ribbon" }, laurel: { label: "Laurel wreath" }, sunburst: { label: "Sunburst" },
  confetti: { label: "Celebration" }, chitenge: { label: "Chitenge" }, notice: { label: "Official notice" }, side: { label: "Side panel" },
  wave: { label: "Waves" }, minimal: { label: "Simple and elegant" }, starry: { label: "Starry night" }, memorial: { label: "In memory", photo: true },
  stripes: { label: "Bold stripes", photo: true }, bubbles: { label: "Bubbles" },
};

export const POSTER_GROUPS: Record<string, string> = { admissions: "Admissions", learning: "Exams and learning", events: "Events and sport", notices: "Notices", greetings: "Holidays and greetings" };

/** Wording, in order: small line on top, headline, flowing line, details (one per line), date, place, button. {year}, {next} and {school} are filled in. */
export type Wording = [kicker: string, title: string, accent: string, body: string, when: string, where: string, cta: string];
type Occasion = { key: string; name: string; group: keyof typeof POSTER_GROUPS; icon: PosterIcon; w: Wording; looks: string };
export const OCCASIONS: Occasion[] = [
  // Admissions
  { key: "admissions", name: "Admissions open", group: "admissions", icon: "school", looks: "frame navy classic, photo green modern, arch burgundy elegant, side sky modern",
    w: ["Admissions open", "Enrol now for {next}", "A bright future starts here", "Early childhood, primary and secondary\nQualified, caring teachers\nSafe and well equipped classrooms", "Applications close 31 January {next}", "", "Apply today"] },
  { key: "early", name: "Baby class to Grade 1", group: "admissions", icon: "baby", looks: "bubbles sunshine playful, confetti sky playful, ring teal playful, wave rose playful",
    w: ["Now enrolling", "Baby class to Grade 1", "Where little ones love to learn", "Play based learning\nSmall, happy classes\nMeals and a safe playground", "Places for {next} are limited", "", "Book a visit"] },
  { key: "secondary", name: "Grade 8 and Form 1 places", group: "admissions", icon: "backpack", looks: "royal navy classic, stripes green modern, photo black modern, ribbon burgundy classic",
    w: ["Secondary school", "Grade 8 and Form 1 places for {next}", "Excellence in every subject", "Science, arts and commercial subjects\nComputer and science laboratories\nSport, clubs and leadership", "Entrance tests every Saturday", "", "Enrol now"] },
  { key: "boarding", name: "Boarding places", group: "admissions", icon: "bed", looks: "arch green elegant, frame burgundy classic, ring navy elegant, minimal slate elegant",
    w: ["Boarding school", "Boarding places available", "A home away from home", "Supervised evening study\nNutritious meals every day\nCaring matrons and 24 hour security", "", "", "Reserve a bed"] },
  { key: "openday", name: "Open day", group: "admissions", icon: "users", looks: "sunburst sky modern, photo navy elegant, ribbon teal classic, confetti green modern",
    w: ["You are invited", "Open day", "Come and see our school", "Meet our teachers\nTour the classrooms and laboratories\nAsk about fees and enrolment", "Saturday 7 February {next}, 09:00", "{school}", "Everyone is welcome"] },
  { key: "welcome", name: "Welcome to new pupils", group: "admissions", icon: "smile", looks: "confetti sunshine playful, arch teal elegant, wave sky modern, bubbles rose playful",
    w: ["A warm welcome", "Welcome to our new pupils", "We are so glad you are here", "", "", "", ""] },
  { key: "transport", name: "School bus service", group: "admissions", icon: "bus", looks: "stripes sky modern, notice navy modern, side teal modern, wave green modern",
    w: ["Safe transport", "School bus service", "From your door to our gate", "Routes across town\nTrained, careful drivers\nMorning and afternoon trips", "", "", "Register for the bus"] },
  // Exams and learning
  { key: "newterm", name: "Back to school", group: "learning", icon: "backpack", looks: "bubbles sunshine playful, photo sky modern, wave green modern, stripes burgundy modern",
    w: ["New term", "Back to school", "Ready, set, learn!", "Bring your books, uniform and a big smile", "School opens Monday 12 January {next}", "", ""] },
  { key: "goodluck", name: "Good luck in your exams", group: "learning", icon: "pencil", looks: "royal navy elegant, minimal green elegant, ring purple modern, frame teal classic",
    w: ["To all our candidates", "Good luck in your exams", "Believe in yourself", "Rest well, read the questions carefully and do your best. We are proud of you.", "", "", ""] },
  { key: "results", name: "Congratulations on results", group: "learning", icon: "trophy", looks: "laurel navy classic, laurel green classic, royal black classic, sunburst burgundy elegant",
    w: ["Outstanding results", "Congratulations to our class of {year}", "Hard work pays", "100% pass rate\nTop marks in mathematics and science\nThank you, teachers and parents", "", "", ""] },
  { key: "toppupils", name: "Our top pupils", group: "learning", icon: "medal", looks: "ring navy elegant, laurel burgundy classic, photo purple elegant, arch black classic",
    w: ["Celebrating excellence", "Our top pupils", "Proud of every one of you", "Best in Grade 7\nBest in Grade 9\nBest in Grade 12", "", "", ""] },
  { key: "graduation", name: "Graduation day", group: "learning", icon: "cap", looks: "royal purple classic, laurel black classic, arch navy elegant, confetti burgundy elegant",
    w: ["Class of {year}", "Graduation day", "The sky is the limit", "Parents and guardians are warmly invited to celebrate with us.", "Friday 28 November {year}, 10:00", "School hall", ""] },
  { key: "prizes", name: "Prize giving day", group: "learning", icon: "award", looks: "laurel purple elegant, frame green classic, sunburst black classic, ribbon navy classic",
    w: ["Speech and", "Prize giving day", "Honouring hard work", "Awards for academics, sport, conduct and leadership", "Friday 21 November {year}, 09:00", "School grounds", "Parents are invited"] },
  { key: "science", name: "Science fair", group: "learning", icon: "flask", looks: "stripes teal modern, ring sky modern, side navy modern, bubbles sunshine playful",
    w: ["Young scientists", "Science fair", "Curious minds, big ideas", "Projects and experiments by our pupils\nPrizes for the best ideas", "Thursday 15 May {next}, 10:00", "Science laboratory", "Come and see"] },
  { key: "reading", name: "Reading week", group: "learning", icon: "book", looks: "minimal burgundy elegant, wave teal elegant, bubbles sunshine playful, frame green classic",
    w: ["Read every day", "Reading week", "A book is a friend", "Story time for little ones\nBook swap and spelling games\nDress up as your favourite character", "", "School library", ""] },
  { key: "quiz", name: "Inter-school quiz", group: "learning", icon: "bulb", looks: "stripes purple modern, sunburst navy modern, side burgundy modern, ribbon sky classic",
    w: ["Inter-school", "Quiz competition", "Who will be the champions?", "Mathematics, science, general knowledge and current affairs", "Saturday 14 March {next}, 08:30", "{school}", "Register your team"] },
  { key: "debate", name: "Debate competition", group: "learning", icon: "mic", looks: "royal burgundy elegant, side black modern, minimal navy elegant, stripes green modern",
    w: ["Speak up", "Debate competition", "Words that change the world", "", "Friday 6 March {next}, 14:00", "School hall", ""] },
  { key: "careers", name: "Career day", group: "learning", icon: "briefcase", looks: "side slate modern, photo teal modern, wave navy modern, notice green modern",
    w: ["Plan your future", "Career day", "Dream it. Plan it. Do it.", "Meet doctors, engineers, nurses, lawyers and business people\nAsk them about their work", "Wednesday 18 June {next}, 09:00", "School hall", ""] },
  { key: "trip", name: "School trip", group: "learning", icon: "plane", looks: "wave sky modern, photo teal modern, stripes sky modern, ring green modern",
    w: ["Educational tour", "School trip", "Learning beyond the classroom", "Visit to Victoria Falls and Livingstone Museum\nOpen to Grades 5 to 9", "Friday 10 April {next}", "", "Pay and book by 20 March"] },
  { key: "timetable", name: "Examination timetable", group: "learning", icon: "clipboard", looks: "notice navy classic, notice burgundy modern, minimal slate modern, side green modern",
    w: ["Notice to pupils and parents", "Examination timetable", "", "Mock examinations start on Monday\nPupils must come with pens, pencils and a calculator\nThe full timetable is on the notice board", "Monday 1 September {year}", "", ""] },
  // Events and sport
  { key: "sports", name: "Sports day", group: "events", icon: "medal", looks: "stripes sky modern, stripes burgundy modern, sunburst green modern, photo black modern",
    w: ["Annual", "Sports day", "Faster, higher, stronger", "Athletics, football, netball and fun races\nFood and drinks on sale", "Saturday 16 May {next}, 08:00", "School sports ground", "Come and cheer"] },
  { key: "football", name: "Football tournament", group: "events", icon: "ball", looks: "stripes green modern, ring black modern, side sky modern, sunburst burgundy modern",
    w: ["Inter-school", "Football tournament", "May the best team win", "Boys and girls teams\nTrophies and medals for the winners", "Saturday 23 May {next}, 09:00", "{school}", "Register your team"] },
  { key: "culture", name: "Cultural day", group: "events", icon: "drum", looks: "chitenge earth elegant, chitenge zambia modern, chitenge teal classic, sunburst earth modern",
    w: ["Celebrate our heritage", "Cultural day", "Many tribes, one nation", "Traditional dance and music\nFood from every province\nCome dressed in chitenge", "Friday 17 October {year}, 10:00", "School grounds", ""] },
  { key: "concert", name: "Music and drama evening", group: "events", icon: "music", looks: "starry purple elegant, royal black elegant, wave rose elegant, minimal purple elegant",
    w: ["An evening of", "Music and drama", "Our pupils on stage", "Choir, plays, poems and dance", "Friday 5 December {year}, 17:00", "School hall", "Tickets at the office"] },
  { key: "fundraising", name: "Fundraising day", group: "events", icon: "handHeart", looks: "wave teal modern, ribbon green classic, sunburst rose modern, confetti sky modern",
    w: ["Help us build", "Fundraising day", "Together we can do more", "Every kwacha goes to our new library\nGames, food and music for the whole family", "Saturday 11 April {next}, 09:00", "School grounds", "Give generously"] },
  { key: "anniversary", name: "School anniversary", group: "events", icon: "crown", looks: "laurel burgundy classic, royal navy classic, sunburst black elegant, frame purple traditional",
    w: ["Celebrating", "25 years of excellence", "{school}", "Thank you to every pupil, parent, teacher and friend of the school", "", "", "Join the celebration"] },
  { key: "prayer", name: "Thanksgiving service", group: "events", icon: "church", looks: "minimal navy elegant, frame slate classic, arch teal elegant, royal purple classic",
    w: ["You are invited to our", "Thanksgiving service", "Give thanks in all things", "", "Sunday 30 November {year}, 09:00", "School hall", ""] },
  { key: "cleanup", name: "Clean school day", group: "events", icon: "recycle", looks: "wave green modern, bubbles sunshine playful, stripes teal modern, side green modern",
    w: ["Keep it clean", "Clean school day", "A clean school is a happy school", "Bring a broom, a bag and a friend\nPrizes for the cleanest class", "Friday 27 February {next}", "", ""] },
  { key: "health", name: "Health day", group: "events", icon: "health", looks: "side teal modern, minimal sky modern, wave sky modern, notice teal modern",
    w: ["Free for all pupils", "Health check day", "A healthy child learns better", "Eyes, teeth, weight and height\nDeworming and vaccinations", "Tuesday 3 March {next}", "School clinic", ""] },
  { key: "trees", name: "Tree planting day", group: "events", icon: "sprout", looks: "wave green elegant, bubbles green playful, minimal green elegant, photo green modern",
    w: ["Grow a greener school", "Tree planting day", "Plant a tree, plant a future", "Every pupil plants and cares for one tree", "Friday 12 December {year}", "", ""] },
  // Notices
  { key: "pta", name: "Parents' meeting", group: "notices", icon: "users", looks: "notice navy classic, notice green modern, side burgundy classic, frame slate classic",
    w: ["Notice to all parents", "Parents' meeting (PTA)", "", "Report on the term\nSchool development projects\nAny other business", "Saturday 21 March {next}, 10:00", "School hall", "Your presence is important"] },
  { key: "fees", name: "School fees reminder", group: "notices", icon: "wallet", looks: "notice navy modern, minimal green modern, side slate modern, notice burgundy classic",
    w: ["Friendly reminder", "School fees for this term", "", "Please pay at the school office or by mobile money\nAsk for a receipt for every payment\nThank you for your support", "Due by Friday 30 January {next}", "", "Pay on time"] },
  { key: "closing", name: "School closes", group: "notices", icon: "sun", looks: "wave sky modern, bubbles sunshine playful, notice teal modern, confetti green modern",
    w: ["End of term", "School closes for the holiday", "Rest, read and stay safe", "Report cards are given out on the last day", "Friday 5 December {year}", "", ""] },
  { key: "notice", name: "Important notice", group: "notices", icon: "bell", looks: "notice burgundy classic, notice black modern, minimal navy modern, side navy modern",
    w: ["Important notice", "Change of school hours", "", "From Monday, classes start at 07:30 and end at 13:30\nPupils should arrive by 07:15", "", "", ""] },
  { key: "uniform", name: "Uniform and requirements", group: "notices", icon: "shirt", looks: "notice sky modern, side green modern, minimal burgundy modern, bubbles sunshine playful",
    w: ["Get ready for {next}", "Uniform and requirements", "", "School uniform from the school shop\nExercise books and a mathematical set\nBlack school shoes", "", "School shop", ""] },
  { key: "hiring", name: "We are hiring", group: "notices", icon: "userPlus", looks: "side navy modern, stripes black modern, photo teal modern, minimal burgundy elegant",
    w: ["Join our team", "We are hiring", "Teachers who love to teach", "Mathematics and science teacher\nEarly childhood teacher\nSend your CV and certificates", "Apply by 15 January {next}", "", "Apply now"] },
  // Holidays and greetings
  { key: "christmas", name: "Merry Christmas", group: "greetings", icon: "tree", looks: "starry christmas elegant, frame christmas classic, confetti christmas elegant, royal green classic",
    w: ["Season's greetings", "Merry Christmas", "Peace, joy and love", "From the head teacher, staff and pupils to you and your family", "", "", ""] },
  { key: "newyear", name: "Happy New Year", group: "greetings", icon: "sparkles", looks: "starry black elegant, starry navy modern, sunburst purple elegant, confetti black modern",
    w: ["Cheers to", "Happy New Year {next}", "New year, new goals", "Thank you for a wonderful year. We look forward to welcoming you back.", "", "", ""] },
  { key: "easter", name: "Happy Easter", group: "greetings", icon: "sun", looks: "minimal purple elegant, arch green elegant, wave rose elegant, frame teal classic",
    w: ["Wishing you a", "Happy Easter", "He is risen", "May this Easter fill your home with hope and joy", "", "", ""] },
  { key: "independence", name: "Independence Day", group: "greetings", icon: "flag", looks: "chitenge zambia modern, sunburst zambia classic, ribbon zambia modern, royal zambia classic",
    w: ["24 October", "Happy Independence Day", "One Zambia, one nation", "Proud of our country, proud of our children", "", "", ""] },
  { key: "teachers", name: "Teachers' Day", group: "greetings", icon: "board", looks: "laurel teal elegant, wave rose elegant, arch navy elegant, bubbles sunshine playful",
    w: ["5 October", "Happy Teachers' Day", "Thank you for shaping the future", "To every teacher at {school}: your work changes lives.", "", "", ""] },
  { key: "youth", name: "Youth Day", group: "greetings", icon: "megaphone", looks: "stripes zambia modern, sunburst sky modern, side zambia modern, chitenge zambia modern",
    w: ["12 March", "Happy Youth Day", "The future is in your hands", "", "", "", ""] },
  { key: "women", name: "Women's Day", group: "greetings", icon: "heart", looks: "wave rose elegant, arch purple elegant, minimal rose elegant, ring purple elegant",
    w: ["8 March", "International Women's Day", "Educate a girl, empower a nation", "We celebrate the mothers, teachers and girls of our school", "", "", ""] },
  { key: "mothers", name: "Mother's Day", group: "greetings", icon: "heart", looks: "frame rose classic, bubbles rose playful, minimal rose elegant, confetti rose elegant",
    w: ["To every mother", "Happy Mother's Day", "With love and thanks", "", "", "", ""] },
  { key: "fathers", name: "Father's Day", group: "greetings", icon: "handshake", looks: "side navy modern, royal navy elegant, minimal slate elegant, frame black classic",
    w: ["To every father", "Happy Father's Day", "Thank you for your love and support", "", "", "", ""] },
  { key: "africa", name: "Africa Day", group: "greetings", icon: "globe", looks: "chitenge earth modern, chitenge zambia classic, sunburst earth elegant, wave earth modern",
    w: ["25 May", "Happy Africa Day", "Proudly African", "Celebrating our continent, our cultures and our future", "", "", ""] },
  { key: "heroes", name: "Heroes and Unity Day", group: "greetings", icon: "flag", looks: "royal zambia classic, chitenge zambia elegant, laurel zambia classic, ribbon green classic",
    w: ["Remembering our heroes", "Heroes and Unity Day", "United we stand", "", "", "", ""] },
  { key: "eid", name: "Eid Mubarak", group: "greetings", icon: "moon", looks: "starry teal elegant, starry green elegant, arch teal elegant, royal black elegant",
    w: ["Warm wishes", "Eid Mubarak", "Peace and blessings", "To all our Muslim families and friends", "", "", ""] },
  { key: "birthday", name: "Happy birthday", group: "greetings", icon: "cake", looks: "confetti sunshine playful, confetti rose elegant, bubbles sky playful, sunburst purple modern",
    w: ["Today we celebrate", "Happy birthday", "Have a wonderful day!", "From all your friends and teachers", "", "", ""] },
  { key: "thanks", name: "Thank you", group: "greetings", icon: "heart", looks: "minimal teal elegant, frame burgundy classic, wave purple elegant, arch green elegant",
    w: ["From all of us", "Thank you", "We could not do it without you", "Thank you, parents and friends, for your support this year", "", "", ""] },
  { key: "memory", name: "In loving memory", group: "greetings", icon: "feather", looks: "memorial memorial elegant, memorial navy classic, minimal memorial elegant, frame slate classic",
    w: ["In loving memory", "Our beloved teacher", "Forever in our hearts", "We mourn the passing of a dear member of our school family. Our thoughts and prayers are with the family.", "", "", "Rest in peace"] },
  { key: "congrats", name: "Congratulations", group: "greetings", icon: "party", looks: "sunburst sky modern, confetti purple elegant, laurel green classic, ribbon burgundy elegant",
    w: ["Well done", "Congratulations", "We are proud of you", "To our netball team, winners of the district championship", "", "", ""] },
];

export type PosterTemplate = { id: string; occasion: string; layout: string; palette: string; type: string; icon: PosterIcon; w: Wording };
/** Every template: four looks for each occasion. */
export const POSTERS: PosterTemplate[] = OCCASIONS.flatMap((o) => o.looks.split(",").map((look, i) => {
  const [layout, palette, type] = look.trim().split(" ");
  return { id: `${o.key}-${i + 1}`, occasion: o.key, layout, palette, type, icon: o.icon, w: o.w };
}));
export const occasionOf = (key: string) => OCCASIONS.find((o) => o.key === key);

/** Fills {year}, {next} and {school} in a template's wording. */
export function fillWording(w: Wording, v: { year: number; school: string }): Wording {
  return w.map((x) => x.replaceAll("{year}", String(v.year)).replaceAll("{next}", String(v.year + 1)).replaceAll("{school}", v.school)) as Wording;
}

/** What a school changes on a poster. Kept in the browser only: the picture is made there and nothing is saved on the server. */
export type PosterDraft = { template: string; layout: string; palette: string; own?: string; type: string; size: PosterSize; icon: PosterIcon; logo: boolean; kicker: string; title: string; accent: string; body: string; when: string; where: string; cta: string; contact: string };
