/** A badge of the rule screen (spec §8.4, §9.5): «Усиленное», «Разминка», «Сегодня кнопки: …». */
export default function Badge({ text }: { text: string }) {
  return <span className="badge">{text}</span>;
}
