/** The gallery of premium certificates: what each is called, the colour it starts with, and how its words are laid out.
    `emblem` is where the school's logo sits inside the drawing: x, y and radius in millimetres on the A4 page. `side` l: words on the left. */
export type GalleryItem = { label: string; about: string; color: string; metal?: string; group: string; side?: "l"; seal?: boolean; emblem?: [number, number, number] };
export const GALLERY_GROUPS: Record<string, string> = { graduation: "Graduation", honours: "University and honours", africa: "Made in Africa", modern: "Modern", nature: "Flowers and nature", prizes: "Prizes and talents", kids: "For young children", classic: "Classics" };
export const GALLERY: Record<string, GalleryItem> = {
  gala: { group: "graduation", label: "Gala night", about: "Gold dust falling through a deep night sky", color: "navy" },
  laurels: { group: "graduation", label: "Laurels", about: "One great golden wreath around the name", color: "green" },
  capstone: { group: "graduation", label: "Capstone", about: "A graduation cap as large as the achievement", color: "burgundy", side: "l" },
  sunrise: { group: "graduation", label: "Savanna sunrise", about: "An acacia tree and the first light of a new day", color: "charcoal", side: "l" },
  falls: { group: "graduation", label: "Victoria Falls", about: "The smoke that thunders, with its rainbow", color: "teal", side: "l" },
  charter: { group: "honours", label: "Royal charter", about: "Old parchment, a silk ribbon and a red wax seal", color: "navy", emblem: [44, 44, 19] },
  arms: { group: "honours", label: "Coat of arms", about: "Your logo on a crowned shield with golden scrolls", color: "burgundy", emblem: [148.5, 48, 17] },
  arcade: { group: "honours", label: "Temple of learning", about: "Tall columns and your logo in the gable", color: "navy", emblem: [148.5, 27, 11.5] },
  medallion: { group: "honours", label: "Medallion", about: "A giant golden coin struck with your logo", color: "green", side: "l", emblem: [70, 105, 32.5] },
  deco: { group: "honours", label: "Golden twenties", about: "Black and gold steps in the art-deco style", color: "charcoal" },
  kente: { group: "africa", label: "Woven strips", about: "Bright strips of cloth from an African loom", color: "green", side: "l" },
  mudcloth: { group: "africa", label: "Mud cloth", about: "Marks painted by hand in river mud", color: "orange" },
  basket: { group: "africa", label: "Tonga basket", about: "A basket from the Zambezi valley, woven ring by ring", color: "orange", side: "l" },
  copper: { group: "africa", label: "Copperbelt", about: "Blocks of shining copper on dark steel", color: "charcoal", metal: "bronze", side: "l" },
  beads: { group: "africa", label: "Beadwork", about: "A border threaded bead by bead", color: "teal" },
  bauhaus: { group: "modern", label: "Bold shapes", about: "Circles and squares, like a modern museum", color: "navy", side: "l" },
  silk: { group: "modern", label: "Silk", about: "Fine threads of colour and gold in the wind", color: "purple" },
  origami: { group: "modern", label: "Folded paper", about: "Sharp folds of paper catching the light", color: "sky", side: "l" },
  atelier: { group: "modern", label: "Atelier", about: "Quiet luxury: much white space and one golden ring", color: "charcoal", side: "l" },
  circuit: { group: "modern", label: "Circuit", about: "Your logo on a computer chip, for ICT and science", color: "teal", side: "l", emblem: [236, 105, 21] },
  botanical: { group: "nature", label: "Protea garden", about: "Large proteas and leaves around a golden frame", color: "green" },
  glass: { group: "nature", label: "Stained glass", about: "A glowing church window, for mission schools", color: "purple", side: "l" },
  medal: { group: "prizes", label: "First place", about: "A heavy medal on a striped ribbon, with your logo", color: "navy", side: "l", emblem: [231, 128, 26] },
  track: { group: "prizes", label: "On the track", about: "The lanes of a running track, for sports day", color: "green", side: "l" },
  melody: { group: "prizes", label: "Melody", about: "Notes flowing across the page, for music and choir", color: "purple" },
  stage: { group: "prizes", label: "Curtain call", about: "Red curtains and a spotlight, for drama and debate", color: "burgundy" },
  space: { group: "kids", label: "Little astronaut", about: "A rocket, planets and stars", color: "navy" },
  jungle: { group: "kids", label: "Jungle friends", about: "A lion, an elephant and a giraffe say well done", color: "green" },
  pencils: { group: "kids", label: "Colour pencils", about: "A row of sharp pencils, ready for school", color: "sky" },
  ocean: { group: "kids", label: "Under the sea", about: "Fish, bubbles and a happy whale", color: "sky" },
};
export const inGallery = (x: string) => Object.hasOwn(GALLERY, x);
