import { useEffect, useRef, useState } from 'react';

// 確認つきのボタン。1 回目で「はい／やめる」を出し、「はい」で実行する。
// window.confirm は、埋め込みの画面（アーティファクトなど）では使えないため、画面の中で確かめる。
// needConfirm が false のときは、確認なしで実行する。
export default function ConfirmButton({ children, question, onConfirm, needConfirm = true, className }) {
  const [asking, setAsking] = useState(false);
  const yes = useRef(null);
  useEffect(() => { if (asking) yes.current?.focus(); }, [asking]);
  if (!asking) {
    return <button type="button" className={className} onClick={() => (needConfirm ? setAsking(true) : onConfirm())}>{children}</button>;
  }
  return (
    <span className="confirm" role="group" aria-label={question}>
      <span className="confirm-q">{question}</span>
      <button type="button" ref={yes} className="confirm-yes" onClick={() => { setAsking(false); onConfirm(); }}>はい</button>
      <button type="button" onClick={() => setAsking(false)}>やめる</button>
    </span>
  );
}
