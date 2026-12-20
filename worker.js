const ALLOWED = new Set([
  "cameraFov","speed","jump","gravity","terminal","acceleration","airAcceleration","friction",
  "eyeHeight","playerRadius","cameraRadius","lookSensitivity","pitchSensitivity",
  "weaponX","weaponY","weaponZ","fogNear","fogFar","sun","quality",
  "collision","crosshair","mapVisible","armsVisible","akVisible"
]);
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/assistant") {
      if (request.method !== "POST") return Response.json({error:"Method not allowed."},{status:405});
      if (!env.OPENAI_API_KEY) return Response.json({error:"ChatGPT is not connected yet. Add OPENAI_API_KEY as a Cloudflare Worker secret, then redeploy."},{status:503});
      let body;
      try { body = await request.json(); } catch { return Response.json({error:"Invalid request body."},{status:400}); }
      const message = String(body.message || "").slice(0,1200);
      if (!message.trim()) return Response.json({error:"Write a message first."},{status:400});
      const current = body.settings && typeof body.settings === "object" ? body.settings : {};
      const instructions = [
        "You are the in-game assistant for a mobile Three.js Dust2 FPS.",
        "Help the player diagnose and tune game settings. Do not claim to inspect source code, render frames, or change files.",
        "Return only a JSON object with keys reply and settings. reply is concise plain language. settings is an object containing only requested safe setting changes.",
        "Allowed settings: " + [...ALLOWED].join(", ") + ".",
        "Keep numeric values within reasonable ranges: cameraFov 55-110, speed .5-15, jump 1-16, gravity 2-50, terminal 3-45, acceleration 1-40, airAcceleration 0-20, friction 0-35, eyeHeight .8-2.2, playerRadius .12-.8, cameraRadius .05-.6, lookSensitivity and pitchSensitivity .001-.02, weaponX -.6-.6, weaponY -.8-.5, weaponZ -1.5-.2, fogNear 1-400, fogFar 10-600, sun 0-5, quality .5-2.",
        "Boolean settings must be true or false. Never output code, scripts, URLs, API keys, or instructions to disable security."
      ].join(" ");
      const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
        method:"POST",
        headers:{"Authorization":"Bearer "+env.OPENAI_API_KEY,"Content-Type":"application/json"},
        body:JSON.stringify({
          model:"gpt-4.1-mini",
          temperature:0.2,
          response_format:{type:"json_object"},
          messages:[
            {role:"system",content:instructions},
            {role:"user",content:"Current settings: "+JSON.stringify(current)+"\nUser request: "+message}
          ]
        })
      });
      if (!upstream.ok) return Response.json({error:"AI service request failed ("+upstream.status+"). Check the Cloudflare secret and API account."},{status:502});
      const result = await upstream.json();
      let parsed;
      try { parsed = JSON.parse(result.choices?.[0]?.message?.content || "{}"); }
      catch { return Response.json({error:"The assistant returned an unreadable response."},{status:502}); }
      const settings = {};
      for (const [key,value] of Object.entries(parsed.settings || {})) {
        if (!ALLOWED.has(key)) continue;
        if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) settings[key] = value;
      }
      return Response.json({reply:String(parsed.reply || "Done.").slice(0,1600),settings});
    }
    return env.ASSETS.fetch(request);
  }
};