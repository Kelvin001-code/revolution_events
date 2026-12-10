export const seasonalOccasionTypes = [
  { value: 'christmas', label: 'Christmas', defaultAnimation: 'snow' },
  { value: 'new-year', label: 'New Year', defaultAnimation: 'fireworks' },
  { value: 'eid', label: 'Eid', defaultAnimation: 'lanterns' },
  { value: 'valentines', label: "Valentine's Day", defaultAnimation: 'hearts' },
  { value: 'custom', label: 'Other occasion', defaultAnimation: 'none' },
]

export const seasonalAnimations = [
  { value: 'none', label: 'No animation' },
  { value: 'snow', label: 'Gentle falling snow' },
  { value: 'sparkles', label: 'Subtle sparkles' },
  { value: 'fireworks', label: 'Elegant fireworks' },
  { value: 'lanterns', label: 'Glowing lanterns' },
  { value: 'hearts', label: 'Floating hearts' },
]

export const occasionTitles = Object.fromEntries(
  seasonalOccasionTypes.map(({ value, label }) => [value, label]),
)

export function defaultOccasionAnimation(type) {
  return seasonalOccasionTypes.find((occasion) => occasion.value === type)?.defaultAnimation || 'none'
}
