// In-race HUD markup. The values are written every frame by the controller in ../hud.js, straight to the
// DOM: this component renders once and never again (memo, no props).

import { memo } from 'react';

const ARC = 'M16.7 85 A50 50 0 1 1 103.3 85';
// drift charge: three segments just outside the speed arc (tier 1 / 2 / 3)
const DRIFT_ARCS = ['M6.7 90.8 A61.5 61.5 0 0 1 17.3 15.8', 'M22.1 11.5 A61.5 61.5 0 0 1 97.9 11.5', 'M102.7 15.8 A61.5 61.5 0 0 1 113.3 90.8'];
export const TOAST_POOL = 5;
export const MUD_BLOBS = 8;
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

export const Hud = memo(/** @param {{ nodeRef: any, fxRef: any }} props */ function Hud({ nodeRef, fxRef }) {
  return (
    <>
      <div className="tr-layer tr-hud" ref={nodeRef}>
        <div className="tr-h-pos">
          <span className="tr-h-posn"><span data-r="posn">1</span><sup data-r="poss">st</sup></span>
          <span className="tr-h-post tr-st" data-r="post">/ 8</span>
          <i className="tr-h-posd" />
        </div>
        <div className="tr-h-lap"><small>LAP</small><b data-r="lap">1 / 3</b><em className="tr-h-lapd" /></div>
        {/* Battery battle: the player's cells take the place of the lap counter */}
        <div className="tr-h-bat"><small>BATTERIES</small><span className="tr-h-cells">{times(5, (i) => <i key={i} />)}</span></div>
        {/* stunt mode (timeLeft != null): the score takes the place of position + lap */}
        <div className="tr-h-score"><small>SCORE</small><b data-r="score">0</b></div>
        <div className="tr-h-top">
          <div className="tr-h-toprow">
            <div className="tr-h-item">
              <span className="tr-h-itemic"><span data-r="itemic" /><em className="tr-h-lvl">x2</em></span>
              <span className="tr-h-itemt"><b data-r="itemn">NO ITEM</b><small className="tr-if-keys"><span className="tr-key">SPACE</span>to use</small></span>
            </div>
            <div className="tr-h-power">
              <span className="tr-h-pwic" data-r="pwic">★</span>
              <span className="tr-h-pwt">
                <b data-r="pwn">POWER</b>
                <span className="tr-h-pwbar"><i /></span>
                <small className="tr-h-pwrdy"><span className="tr-key tr-if-keys">E</span><span className="tr-if-keys">ready!</span><span className="tr-if-touch">Ready!</span></small>
              </span>
            </div>
          </div>
          <div className="tr-h-timer"><small data-r="tlabel">TIME</small><b data-r="tleft">0:00.0</b><em data-r="talive">8 LEFT</em></div>
          <div className="tr-h-elim">
            <small data-r="elimt">KNOCKOUT IN</small><b data-r="elims">0</b><em data-r="elima">8 LEFT</em>
          </div>
          <div className="tr-h-ghost"><small>GHOST</small><b data-r="ghost">+0.00</b></div>
        </div>
        <div className="tr-h-times">
          <small>TIME</small><b className="big" data-r="time">0:00.00</b>
          <small>LAP</small><b data-r="lapt">0:00.00</b>
          <small>BEST</small><b className="best" data-r="best">-:--.--</b>
          <small className="dim">LAST</small><b className="dim" data-r="last">-:--.--</b>
        </div>
        <div className="tr-h-map"><canvas /></div>
        {/* what just happened to whom: hits, ultimates, the winner, knockouts (ui.ticker) */}
        <div className="tr-h-ticker" aria-live="polite" />
        <div className="tr-h-speed">
          <svg viewBox="0 0 120 104">
            <defs>
              <linearGradient id="tr-speedgrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#19d3c5" /><stop offset=".6" stopColor="#ffd02e" /><stop offset="1" stopColor="#ff6b1a" />
              </linearGradient>
            </defs>
            <path className="tr-h-arcbg" d={ARC} />
            <path className="tr-h-arcbg2" d={ARC} />
            <path className="tr-h-arc" pathLength="100" d={ARC} />
            <g className="tr-h-darcs">
              {DRIFT_ARCS.map((d, i) => [
                <path className="tr-h-darcbg" d={d} key={'b' + i} />,
                <path className={'tr-h-darc s' + (i + 1)} pathLength="100" d={d} key={'f' + i} />,
              ])}
            </g>
          </svg>
          <div className="tr-h-draft"><small>SLIPSTREAM</small><span><i /></span></div>
          <div className="tr-h-pips">{times(3, (i) => <span className={'s' + (i + 1)} key={i}><i /></span>)}</div>
          <div className="tr-h-kmh"><b data-r="kmh">0</b><small>KM/H</small></div>
          <div className="tr-h-boost">BOOST</div>
        </div>
        <div className="tr-h-alerts">
          <div className="tr-h-wrong">↺ WRONG WAY</div>
          <div className="tr-h-jam">⚡ STEERING JAMMED</div>
        </div>
        {/* stunt feed: running combo + stacking toasts (ui.popup) */}
        <div className="tr-h-feed">
          <div className="tr-h-combo">
            <b data-r="combo">x2</b>
            <span className="tr-h-combot"><small>COMBO</small><span className="tr-h-combobar"><i /></span></span>
            <em data-r="cscore">0</em>
          </div>
          <div className="tr-h-toasts">
            {times(TOAST_POOL, (i) => <div className="tr-h-toast" key={i}><span /><em /></div>)}
          </div>
        </div>
      </div>
      {/* countdown + banner + full-screen effects live on their own always-on layer so they work even while the HUD is hidden */}
      <div className="tr-layer tr-hud tr-fx on" ref={fxRef}>
        <div className="tr-sfx tr-sfx-mud">{times(MUD_BLOBS, (i) => <i key={i} />)}</div>
        <div className="tr-sfx tr-sfx-jam"><i /><i /><i /></div>
        <div className="tr-sfx tr-sfx-squash"><i /><i /></div>
        <div className="tr-sfx tr-sfx-flash" />
        <div className="tr-sfx tr-sfx-dark"><i /></div>
        <div className="tr-uwarn"><span><i>Hit by</i><b /><em /></span></div>
        <div className="tr-ures"><span><i /><em /><b /></span></div>
        <div className="tr-umarks">{times(8, (i) => <i key={i} />)}</div>
        <div className="tr-ulti"><span className="tr-ulti-ic" /><span className="tr-ulti-tx"><small>Ultimate</small><b /></span></div>
        <div className="tr-replay"><span className="tr-replay-tag"><i />Replay</span><b /><small><span className="tr-if-keys"><span className="tr-key">ENTER</span>skip</span><span className="tr-if-touch">Tap to skip</span></small></div>
        <div className="tr-coach">
          <div className="tr-coach-box">
            <span className="tr-coach-n" />
            <div className="tr-coach-tx"><b /><p /></div>
            <span className="tr-coach-keys" />
            <span className="tr-coach-ok">✓</span>
          </div>
          <button className="tr-coach-skip" type="button">Skip tutorial</button>
        </div>
        <div className="tr-podl">
          <span className="tr-podl-tag">Winner</span><b />
          <div><span><i>2nd</i><em /></span><span><i>3rd</i><em /></span></div>
          <small><span className="tr-if-keys"><span className="tr-key">ENTER</span>continue</span><span className="tr-if-touch">Tap to continue</span></small>
        </div>
        <div className="tr-h-count" />
        <div className="tr-h-flash" />
      </div>
    </>
  );
});
