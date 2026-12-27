/** The line KPIs the evaluation scripts print, by their key in results.json (sim/FORMAT.md). */
export const MEASURES = {
  output: { name: 'Good units a shift', unit: 'units' },
  throughputPerHour: { name: 'Good units an hour', unit: '1/h' },
  oee: { name: 'OEE', unit: 'share' },
  scrap: { name: 'Scrapped a shift', unit: 'units' },
  leadTimeMean: { name: 'Lead time', unit: 's' },
  wipMean: { name: 'Units in the line', unit: 'units' },
  downtimeMinutes: { name: 'Stopped', unit: 'min' },
  contribution: { name: 'Contribution a shift', unit: 'money' },
  profit: { name: 'Profit a shift', unit: 'money' },
};
