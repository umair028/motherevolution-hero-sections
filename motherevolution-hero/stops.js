/* The photos on the globe, west to east. There are ten photos for twelve countries, so two are used twice;
   the ones that repeat are far apart, and a spin never brings up a photo that is already on the pile.

   photo    a picture, for example "images/japan.jpg"; shown square, from the middle, in black and white
   thumb    optional small copy of the photo, for the globe
   alt      a short description of it for people who can't see it
   word     how that country says "mother"; shown large under the photo
   pin      [latitude, longitude] of its pin; keep pins about 15 degrees apart so they don't touch
   code     ISO 3166 numeric country code; lights that country up on the globe
   credit   optional: { by, page, licence, licenceUrl } for a photo that needs one */
window.MR_STOPS = [
  {
    country: "the USA", word: "Mom", code: 840, pin: [37, -110],
    photo: "images/baby.jpg", thumb: "images/small/baby.jpg",
    alt: "A mother's hands holding a sleeping baby against her shoulder",
  },
  {
    country: "Mexico", word: "Mamá", code: 484, pin: [20.5, -90],
    photo: "images/tasting.jpg", thumb: "images/small/tasting.jpg",
    alt: "A child tasting from a spoon beside a large pot",
  },
  {
    country: "Peru", word: "Mamá", code: 604, pin: [-12, -74],
    photo: "images/bills.jpg", thumb: "images/small/bills.jpg",
    alt: "Hands writing in a chequebook",
  },
  {
    country: "Brazil", word: "Mãe", code: 76, pin: [-20, -46],
    photo: "images/tears.jpg", thumb: "images/small/tears.jpg",
    alt: "A mother's hand holding a crying girl's face",
  },
  {
    country: "France", word: "Maman", code: 250, pin: [48.5, -1],
    photo: "images/dinner.jpg", thumb: "images/small/dinner.jpg",
    alt: "Hands chopping onions on a board",
  },
  {
    country: "Italy", word: "Mamma", code: 380, pin: [39.5, 15],
    photo: "images/baking.jpg", thumb: "images/small/baking.jpg",
    alt: "A whisk in a measuring jug of milk",
  },
  {
    country: "South Africa", word: "Umama", code: 710, pin: [-31, 22],
    photo: "images/baby.jpg", thumb: "images/small/baby.jpg",
    alt: "A mother's hands holding a sleeping baby against her shoulder",
  },
  {
    country: "Egypt", word: "Umm", code: 818, pin: [26.5, 31],
    photo: "images/haircut.jpg", thumb: "images/small/haircut.jpg",
    alt: "Hands trimming a child's fringe with scissors",
  },
  {
    country: "India", word: "Maa", code: 356, pin: [23, 78.5],
    photo: "images/sniffles.jpg", thumb: "images/small/sniffles.jpg",
    alt: "A hand holding a tissue to the nose of someone in glasses",
  },
  {
    country: "China", word: "Mama", code: 156, pin: [38, 110],
    photo: "images/tears.jpg", thumb: "images/small/tears.jpg",
    alt: "A mother's hand holding a crying girl's face",
  },
  {
    country: "Australia", word: "Mum", code: 36, pin: [-27, 145],
    photo: "images/calendar.jpg", thumb: "images/small/calendar.jpg",
    alt: "A hand with a pen over a full calendar",
  },
  {
    country: "Japan", word: "Okaasan", code: 392, pin: [36.5, 139.5],
    photo: "images/lunch.jpg", thumb: "images/small/lunch.jpg",
    alt: "Hands packing food into a lunch bag",
  },
];
