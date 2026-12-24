import { useNavigate } from 'react-router-dom';
import { useHome } from '../data';
import { FORMS } from '../forms';
import { LoadErr, Svg } from '../ui';

export const Locked = () => <div className="locked">Your day is closed. Only the owner can post or change today's entries. Handovers still work.</div>;

export default function Home() {
  const nav = useNavigate();
  const { data, error } = useHome();
  return (
    <>
      <LoadErr error={error} />
      {data?.closed && <Locked />}
      <span className="h15">New transaction</span>
      <div className="tiles">
        {Object.entries(FORMS).map(([key, f]) => (
          <button key={key} onClick={() => nav('/new/' + key)}>
            <span className="tile-ic" style={{ background: f.bg, color: f.fg }}><Svg d={f.icon} /></span>
            <span className="tile-label">{f.label}</span>
            <span className="tile-hint">{f.hint}</span>
          </button>
        ))}
      </div>
    </>
  );
}
