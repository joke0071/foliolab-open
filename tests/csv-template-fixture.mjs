export const firstCSV='Datum;Typ;Position;Menge;ID;Kontoreferenz\n2025-02-01;deposit;CASH;25,50;card11-a;DEMO-4711\n2025-02-02;withdraw;CASH;10,25;card11-b;DEMO-4711';
export const secondCSV='Datum;Typ;Position;Menge;ID;Kontoreferenz\n2025-03-01;deposit;CASH;8,75;card11-c;DEMO-4711\n2025-03-02;withdraw;CASH;4,00;card11-d;DEMO-4711';
export const changedCSV=secondCSV.replace('Menge;ID;Kontoreferenz','Netto;ID;Referenz des Kontos');
export const wrongCSV=secondCSV.replaceAll('DEMO-4711','DEMO-9911');
export const expected={opening:'100',afterFirst:'115.25',closing:'120'};
