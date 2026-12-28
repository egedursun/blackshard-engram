import { FOOD } from "../fx/props/meals";

export type FoodKey = keyof typeof FOOD;

export const PIECES: Record<string, FoodKey[]> = {
  omelette: ["egg", "yolk", "pepper"],
  shakshuka: ["tomato", "pepper", "onion", "yolk"],
  fried_eggs: ["egg", "yolk", "parsley"],
  fried_rice: ["rice", "corn", "green", "egg"],
  pad_thai: ["pasta", "shrimp", "peanut", "lime"],
  steak: ["beef", "beefPink", "herb"],
  lentil_stew: ["lentil", "onion", "potato"],
  tomato_soup: ["soupTomato", "tomato", "onion"],
  spaghetti: ["pasta", "sauce", "basil"],
  pilaf: ["rice", "onion", "saffron"],
  curry: ["chicken", "curry", "onion", "chili"],
  bean_stew: ["whiteBean", "tomato", "onion"],
  pizza: ["dough", "sauce", "mozz", "pepperoni"],
  lasagne: ["pasta", "sauce", "beef", "mozz"],
  baked_potato: ["potato", "cheese", "herb"],
  moussaka: ["aubergine", "beef", "tomato", "cream"],
  apple_pie: ["apple", "dough", "crust"],
  kofte: ["beef", "onion", "parsley"],
  kebab: ["beef", "pepper", "onion"],
  grilled_chicken: ["chicken", "lemon", "herb"],
  grilled_salmon: ["salmon", "lemon", "herb"],
  grilled_vegetables: ["zucchini", "pepper", "aubergine", "yellowPepper"],
  ravioli: ["dough", "cheese", "herb"],
  pierogi: ["dough", "potato", "onion"],
  empanadas: ["dough", "beef", "onion"],
  naan: ["dough", "crumb"],
  sushi: ["sushiRice", "nori", "tuna", "cucumber"],
  kimbap: ["sushiRice", "nori", "egg", "cucumber"],
  wrap: ["tortilla", "chicken", "lettuce", "tomato"],
  burrito: ["tortilla", "rice", "bean", "cheese"],
  dolma: ["wrapGreen", "rice", "herb"],
  fries: ["potato", "fries"],
  fried_chicken: ["chicken", "fried", "crumb"],
  fish_and_chips: ["white", "fried", "potato"],
  samosa: ["dough", "potato", "green"],
  donut: ["dough", "glaze"],
  greek_salad: ["tomato", "cucumber", "feta", "olive"],
  caesar_salad: ["lettuce", "chicken", "crumb", "cheese"],
  tabbouleh: ["parsley", "grain", "tomato", "lemon"],
  ceviche: ["white", "lime", "onion", "chili"],
  poke_bowl: ["sushiRice", "tuna", "avocado", "cucumber"],
  avocado_toast: ["toast", "avocado", "yolk"],
};

export function piecesOf(dish: string): string[] {
  return (PIECES[dish] ?? ["herb", "tomato"]).map((k) => FOOD[k]);
}
