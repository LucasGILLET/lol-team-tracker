/**
 * « Voir les chiffres » sous un graphique : les mêmes données en tableau,
 * pour lire une valeur précise, sur téléphone (sans survol) ou avec un lecteur d'écran.
 */
export function Figures({ head, rows, caption }: { head: React.ReactNode[]; rows: React.ReactNode[][]; caption?: string }) {
  if (!rows.length) return null;
  return (
    <details className="figs">
      <summary>Voir les chiffres</summary>
      <div className="figs-w">
        <table>
          {caption && <caption>{caption}</caption>}
          <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j ? <td key={j}>{c}</td> : <th key={j} scope="row">{c}</th>))}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}
