// 場景裡的東西：從海報原檔轉出來的模型、狐狸的動作、色帶上的程式碼。
import data from './poster-models.js';

export const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

/* 三角形清單，每個頂點帶顏色和重心座標（線框就是靠它畫的） */
export class Tris {
  constructor() { this.p = []; this.c = []; this.b = []; }
  tri(a, b, c, col) {
    this.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.c.push(...(Array.isArray(col[0]) ? col[i] : col));
    this.b.push(1, 0, 0, 0, 1, 0, 0, 0, 1);
  }
  // 放一個海報裡的模型；at 可以搬移和縮放
  add(name, at = v => v) {
    const { p, c, pal } = data[name], cols = pal.map(h => hex('#' + h)), v = i => at([p[i] / 1000, p[i + 1] / 1000, p[i + 2] / 1000]);
    c.forEach((k, i) => this.tri(v(i * 9), v(i * 9 + 3), v(i * 9 + 6), cols[k])); return this;
  }
}

/* 狐狸的骨架：不是一根一根的骨頭，而是「離脖子、耳朵、尾巴根部多遠」決定轉多少。
   權重只看座標，所以疊在一起的頂點一定一起動，切面不會裂開。
   座標：狐狸面向 -x，高約 4.6，+z 是鏡頭方向。 */
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export function poseFox(rest, out, { yaw = 0, pitch = 0, tail = 0, lift = 0, ear = [0, 0], breath = 0 }) {
  for (let i = 0; i < rest.length; i += 3) {
    let x = rest[i], y = rest[i + 1], z = rest[i + 2]; const x0 = x, y0 = y, z0 = z;
    const b = breath * smooth(.6, 1.6, y0) * (1 - smooth(2.4, 3.0, y0)) * smooth(-1.1, -.4, x0); z *= 1 + b; x -= b * .35;
    // 尾巴：越靠近尾尖轉得越多
    const t = smooth(-1.1, -3.8, x0); if (t > 0) { const a = tail * t, r = x + 1.1, c = Math.cos(a), s = Math.sin(a); x = -1.1 + r * c + z * s; z = -r * s + z * c; y += lift * t * t; }
    const e = smooth(3.92, 4.55, y0); if (e > 0) { const a = ear[z0 > 0 ? 0 : 1] * e, r = y - 3.92, q = x - .6; x = .6 + q * Math.cos(a) + r * Math.sin(a); y = 3.92 + r * Math.cos(a) - q * Math.sin(a); }
    const h = x0 > -1.05 ? smooth(2.45, 3.05, y0 + Math.max(0, -x0) * .25) : 0; if (h > 0) { const a = pitch * h, r = x - .45, q = y - 2.7; x = .45 + r * Math.cos(a) + q * Math.sin(a); y = 2.7 - r * Math.sin(a) + q * Math.cos(a); }
    const n = x0 > -1.05 ? smooth(1.7, 3.0, y0) : 0; if (n > 0) { const a = yaw * n, r = x - .45; x = .45 + r * Math.cos(a) + z * Math.sin(a); z = -r * Math.sin(a) + z * Math.cos(a); }
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
  }
}

/* 色帶上的程式碼。可以整段換掉，會自動上色 */
const CODE = `using UnityEngine;
using UnityEngine.InputSystem;

public class FoxController : MonoBehaviour
{
    public float jumpForce = 6f;
    public float jumpGap = 0.4f;
    public LayerMask grass;
    protected float lastJumpTime;
    Rigidbody body;

    void Awake()
    {
        body = GetComponent<Rigidbody>();
    }

    public void OnJump(InputAction.CallbackContext context)
    {
        if (context.performed)
        {
            Jump();
        }
    }

    void Jump()
    {
        if (Time.time - lastJumpTime < jumpGap)
        {
            return;
        }
        if (!IsOnGrass())
        {
            return;
        }
        Vector3 push = Vector3.up * jumpForce;
        body.AddForce(push, ForceMode.Impulse);
        lastJumpTime = Time.time;
    }

    bool IsOnGrass()
    {
        Vector3 from = transform.position;
        return Physics.CheckSphere(from, 0.2f, grass);
    }
}`;
const KEY = /^(using|public|protected|class|float|void|if|return|bool)$/, TYPE = /^(FoxController|MonoBehaviour|Rigidbody|InputAction|CallbackContext|LayerMask|Vector3|ForceMode|Physics|Time)$/;
export const codeLines = CODE.split('\n').map(l => { const us = l.startsWith('using'); return [...l.matchAll(/\s+|[A-Za-z_]\w*|\d[\w.]*|./g)].map(m => { const s = m[0], next = l.slice(m.index + s.length);
  return [s, KEY.test(s) ? '#9186d2' : us && /\w/.test(s) ? '#b9629a' : TYPE.test(s) ? '#c68d6a' : /^\w/.test(s) && /^(<\w+>)?\(/.test(next) ? '#ca6571' : /^\d/.test(s) ? '#86b08e' : /[=*<>!-]/.test(s) ? '#6ea7b1' : '#a5a2b2']; }); });
