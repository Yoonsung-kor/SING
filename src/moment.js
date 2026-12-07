// The season and time of day on the phone's own clock, so a recommendation can fit the moment (survey ask, 12/5).
// Only these two words ever leave the phone: no date, no hour, no place.
export const SEASONS = Object.freeze(['spring', 'summer', 'autumn', 'winter']);
export const TIMES_OF_DAY = Object.freeze(['morning', 'afternoon', 'evening', 'night']);
const SEASON_WORDS = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
const TIME_WORDS = { morning: '아침', afternoon: '낮', evening: '저녁', night: '밤' };

/** Korean seasons by month (3-5 spring, 6-8 summer, 9-11 autumn, 12-2 winter); morning 5-11, afternoon 11-17, evening 17-21, night otherwise. */
export function momentOf(date) {
  const month = date.getMonth() + 1;
  const hour = date.getHours();
  const season = month >= 3 && month <= 5 ? 'spring' : month >= 6 && month <= 8 ? 'summer' : month >= 9 && month <= 11 ? 'autumn' : 'winter';
  const timeOfDay = hour >= 5 && hour < 11 ? 'morning' : hour >= 11 && hour < 17 ? 'afternoon' : hour >= 17 && hour < 21 ? 'evening' : 'night';
  return { season, timeOfDay };
}

export function isMoment(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 2
    && SEASONS.includes(value.season) && TIMES_OF_DAY.includes(value.timeOfDay);
}

/** '겨울 저녁', or '' for anything that is not a moment. */
export function momentWords(when) {
  return isMoment(when) ? `${SEASON_WORDS[when.season]} ${TIME_WORDS[when.timeOfDay]}` : '';
}
