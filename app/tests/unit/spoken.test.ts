import { expect, it } from 'vitest';
import { languageOf, spoken } from '../../bridge/api/spoken.ts';

it.each([
  ['The train leaves at 7:45 and costs 23 dollars.', 'The train leaves at seven forty-five and costs twenty-three dollars.'],
  ['Meet you at 9:00 or 10:05.', "Meet you at nine o'clock or ten oh five."],
  ['It costs $1, not $1,250 or $4.50.', 'It costs one dollar, not one thousand two hundred fifty dollars or four dollars fifty.'],
  ['The answer is not 0, it is 3.14, or 50%.', 'The answer is not zero, it is three point one four, or fifty percent.'],
  ['Call the office on 5550142.', 'Call the office on five five five zero one four two.'],
  ['In 2026 there are 1,000,000 of them and 118 buses.', 'In two thousand twenty-six there are one million of them and one hundred eighteen buses.'],
])('writes the numbers in %j as words', (text, words) => { expect(spoken(text)).toBe(words); });

it.each([
  ['The weather is lovely today.', 'en'], ['Das Wetter ist heute schön.', 'de'], ["Il fait beau aujourd'hui, alors nous allons au parc.", 'fr'], ['Hoy hace muy buen tiempo, así que vamos al parque.', 'es'],
  ['Oggi il tempo è bellissimo.', 'it'], ['O tempo está lindo hoje, então vamos ao parque.', 'pt'], ['Het weer is vandaag prachtig, dus we gaan naar het park.', 'nl'], ['Vädret är härligt idag.', 'sv'],
  ['Vejret er dejligt i dag, så vi går i parken.', 'da'], ['Sää on tänään ihana, joten menemme puistoon.', 'fi'], ['Dzisiaj jest piękna pogoda, więc idziemy do parku.', 'pl'], ['Bugün hava çok güzel.', 'tr'],
  ['今日は天気がいいので、公園に行きます。', 'ja'], ['今天天气很好。', 'zh'], ['오늘은 날씨가 좋아요.', 'ko'], ['الطقس جميل', 'ar'], ['מזג האוויר', 'he'], ['Ο καιρός', 'el'], ['OK', null],
])('knows the language of %j', (text, language) => { expect(languageOf(text)).toBe(language); });

it.each(['El tren sale a las 7:45.', 'Der Zug kostet 23 Euro.', 'Está en la sala 23, for you.', 'Use the GPT4 build b13368.', 'This is version 1.2.3 for you.'])(
  'leaves %j alone', (text) => { expect(spoken(text)).toBe(text); });
