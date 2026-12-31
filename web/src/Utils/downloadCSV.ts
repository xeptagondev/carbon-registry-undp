import moment from 'moment';

// Spreadsheet apps treat a cell starting with = + - @ (or tab / CR) as a formula, so a
// user-entered value such as =HYPERLINK(...) would run when the file is opened. Such
// text gets a leading ' to show as text. Plain numbers, negative ones included, are kept.
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/;

// Every cell is quoted and embedded quotes doubled, so commas, quotes and line
// breaks in a value no longer shift the columns.
const toCsvCell = (value: unknown): string => {
  let text = value === undefined || value === null ? '' : String(value);
  if (FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export function downloadCSV(data: any, filename = 'data.csv', filterCols: string[] = []) {
  // Extract headers from object keys
  const headers = Object.keys(data[0]).filter((key: string) => !filterCols.includes(key));

  // Map objects to CSV rows
  const csvContent = [
    headers.map(toCsvCell).join(','), // Header row
    ...Object.values(data).map((row: any) =>
      headers
        .map((field) => {
          if (field === 'startDate') {
            return toCsvCell(moment.unix(Number(row[field])).format('DD/MM/YYYY'));
          }
          return toCsvCell(row[field]);
        })
        .join(',')
    ), // Data rows
  ].join('\n');

  // Create a Blob and a temporary anchor element
  const blob = new Blob([csvContent], { type: 'text/csv' });
  const link = document.createElement('a');

  // Create download link
  link.href = URL.createObjectURL(blob);
  link.download = filename;

  // Trigger the download
  document.body.appendChild(link);
  link.click();

  // Cleanup
  document.body.removeChild(link);
}

// Example usage:
// const data = [
//     ["Name", "Age", "City"],
//     ["Alice", 25, "New York"],
//     ["Bob", 30, "Los Angeles"],
//     ["Charlie", 28, "Chicago"]
// ];

// // Call function to download CSV
// downloadCSV(data, "my_data.csv");
