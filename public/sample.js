export const sample = {
  version: 1,
  title: 'Greenhouse allocation',
  cells: [
    ['A1', 'Tray inventory'], ['A3', 'Variety'], ['B3', 'Bench A'], ['C3', 'Bench B'], ['D3', 'All benches'],
    ['A4', 'Basil'], ['B4', '14'], ['C4', '9'], ['D4', '=SUM(B4:C4)'],
    ['A5', 'Lemon balm'], ['B5', '8'], ['C5', '18'], ['D5', '=SUM(B5:C5)'],
    ['A6', 'Thyme'], ['B6', '11'], ['C6', '5'], ['D6', '=SUM(B6:C6)'],
    ['A7', 'Fennel'], ['B7', '6'], ['C7', '17'], ['D7', '=SUM(B7:C7)'],
    ['A9', 'Total trays'], ['B9', '=SUM(B4:B7)'], ['C9', '=SUM(C4:C7)'], ['D9', '=SUM(D4:D7)'],
    ['A11', 'Selected bench'], ['B11', 'B9'], ['C11', '=INDIRECT(B11)'],
    ['A12', 'Ready threshold'], ['B12', '35'], ['C12', '=IF(C11>=B12,"Ready","Needs stock")'],
    ['A13', 'Reserve trays'], ['B13', '4'], ['C13', '=IF(C11>=B12,C11-B12,B13)'],
  ],
};
