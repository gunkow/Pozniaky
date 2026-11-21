const TAU = Math.PI * 2;

function orbit(offset, angle, radius, center = 0) {
  offset.set(center + radius * Math.cos(angle), radius * Math.sin(angle), 0);
  return angle - Math.PI / 2;
}

const formations = [
  {
    name: 'Подвійна спіраль', width: 20 / 3, height: 20 / 3,
    pose(offset, phase, index) {
      return orbit(offset, phase + Math.PI / 6 + index * Math.PI, this.width);
    },
  },
  {
    name: 'Трикутник', width: 12, height: 12, rate: -0.7,
    pose(offset, phase, index) {
      return orbit(offset, phase + Math.PI / 2 + index * TAU / 3, this.width);
    },
  },
  {
    name: 'Ромб', width: 16, height: 16, rate: 0.9,
    pose(offset, phase, index) {
      const tilt = 0.42 * Math.sin(phase);
      orbit(offset, tilt + index * TAU / 4, this.width);
      return tilt;
    },
  },
  {
    name: 'Хвиля', width: 18, height: 14, rate: 0.8,
    pose(offset, phase, index) {
      const crest = phase - index * 0.72;
      offset.set((index - 2) * 9, -this.height * Math.sin(crest), 0);
      return -0.46 * Math.sin(crest);
    },
  },
  {
    name: 'Дві трійки', width: 26, height: 16, rate: 0.75,
    pose(offset, phase, index) {
      const side = index % 2 ? 1 : -1;
      const rank = Math.floor(index / 2) - 1;
      offset.set(side * (18 + rank * 8), side * 12 * Math.sin(phase) + rank * 4, 0);
      return side * 0.52 * Math.cos(phase);
    },
  },
  {
    name: 'Пульсуюча спіраль', width: 18, height: 18, rate: -0.64,
    pose(offset, phase, index) {
      return orbit(offset, phase + index * TAU / 7, 14 + 4 * Math.sin(phase * 0.52));
    },
  },
  {
    name: 'Подвійне колесо', width: 32, height: 11, rate: 0.83,
    pose(offset, phase, index) {
      const side = index % 2 ? 1 : -1;
      const angle = side * phase + Math.floor(index / 2) * TAU / 4;
      return orbit(offset, angle, this.height, side * 21);
    },
  },
  {
    name: 'Клин', width: 45, height: 15, rate: 0.8,
    trail(index) { return Math.ceil(index / 2) * 8.5 + (index % 2 ? 1.5 : 0); },
    pose(offset, phase, index) {
      const rank = Math.ceil(index / 2);
      const wing = rank * (index % 2 ? -9.5 : 9.5);
      offset.set(wing + 7 * Math.sin(phase), wing * (0.23 + 0.14 * Math.sin(phase)), 0);
      return 0.68 * Math.sin(phase - rank * 0.62);
    },
  },
  {
    name: 'Два ряди', width: 28, height: 14, rate: 0.74,
    trail(index) { return Math.floor(index / 2) * 3 + (index % 2 ? 14 : 0); },
    pose(offset, phase, index) {
      const side = index % 2 ? 1 : -1;
      const column = Math.floor(index / 2);
      offset.set((column - 2) * 12 + side * 3.5, side * this.height * Math.cos(phase), 0);
      return side * 0.58 * Math.sin(phase);
    },
  },
];

export function getMegaFormation(count) {
  return formations[count - 2];
}
