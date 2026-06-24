import { useState, useCallback } from "react";
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ScatterChart, Scatter, Cell } from "recharts";

const API_BASE = "https://www.googleapis.com/youtube/v3";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAYS_BN = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];
const HOURS = Array.from({ length: 24 }, (_, i) => `${i}:00`);

function formatNum(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
  if (n >= 1000) return (n / 1000).toFixed(1) + "K";
  return n?.toString() || "0";
}

function StatCard({ label, value, sub, color }) {
  return (
    <div style={{
      background: "#0f0f0f",
      border: `1px solid ${color}33`,
      borderRadius: 12,
      padding: "16px 20px",
      flex: 1,
      minWidth: 140,
    }}>
      <div style={{ color: "#888", fontSize: 12, marginBottom: 4 }}>{label}</div>
      <div style={{ color, fontSize: 24, fontWeight: 700 }}>{value}</div>
      {sub && <div style={{ color: "#555", fontSize: 11, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

export default function App() {
  const [apiKey, setApiKey] = useState("");
  const [channelInput, setChannelInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [channelData, setChannelData] = useState(null);
  const [videos, setVideos] = useState([]);
  const [step, setStep] = useState("input"); // input | result

  const fetchAll = useCallback(async () => {
    if (!apiKey.trim() || !channelInput.trim()) {
      setError("API Key এবং Channel URL/ID দুটোই দিন।");
      return;
    }
    setLoading(true);
    setError("");
    try {
      // Resolve channel ID
      let channelId = channelInput.trim();
      if (channelId.includes("youtube.com")) {
        const match = channelId.match(/(?:channel\/|@)([\w-]+)/);
        if (match) channelId = match[1];
      }

      // Try as handle first if starts with @
      let channelRes;
      if (channelId.startsWith("@") || !channelId.startsWith("UC")) {
        const handle = channelId.startsWith("@") ? channelId.slice(1) : channelId;
        channelRes = await fetch(`${API_BASE}/channels?part=snippet,statistics&forHandle=${handle}&key=${apiKey}`);
      } else {
        channelRes = await fetch(`${API_BASE}/channels?part=snippet,statistics&id=${channelId}&key=${apiKey}`);
      }
      const channelJson = await channelRes.json();
      if (!channelJson.items?.length) throw new Error("Channel খুঁজে পাওয়া যায়নি। Channel ID বা Handle চেক করুন।");

      const ch = channelJson.items[0];
      setChannelData({ ...ch.snippet, ...ch.statistics, id: ch.id });
      const realId = ch.id;

      // Fetch uploads playlist
      const uploadsPlaylist = ch.contentDetails?.relatedPlaylists?.uploads ||
        (await fetch(`${API_BASE}/channels?part=contentDetails&id=${realId}&key=${apiKey}`)
          .then(r => r.json())
          .then(d => d.items?.[0]?.contentDetails?.relatedPlaylists?.uploads));

      if (!uploadsPlaylist) throw new Error("Upload playlist পাওয়া যায়নি।");

      // Fetch up to 50 videos
      const playlistRes = await fetch(`${API_BASE}/playlistItems?part=snippet&playlistId=${uploadsPlaylist}&maxResults=50&key=${apiKey}`);
      const playlistJson = await playlistRes.json();
      const videoIds = playlistJson.items?.map(i => i.snippet.resourceId.videoId) || [];

      if (!videoIds.length) throw new Error("কোনো video পাওয়া যায়নি।");

      // Fetch video stats
      const statsRes = await fetch(`${API_BASE}/videos?part=statistics,snippet&id=${videoIds.join(",")}&key=${apiKey}`);
      const statsJson = await statsRes.json();

      const parsed = statsJson.items?.map(v => ({
        id: v.id,
        title: v.snippet.title,
        publishedAt: v.snippet.publishedAt,
        thumbnail: v.snippet.thumbnails?.medium?.url,
        views: parseInt(v.statistics.viewCount || 0),
        likes: parseInt(v.statistics.likeCount || 0),
        comments: parseInt(v.statistics.commentCount || 0),
        dayOfWeek: new Date(v.snippet.publishedAt).getDay(),
        hour: new Date(v.snippet.publishedAt).getHours(),
      })) || [];

      setVideos(parsed);
      setStep("result");
    } catch (e) {
      setError(e.message || "কিছু একটা ভুল হয়েছে।");
    } finally {
      setLoading(false);
    }
  }, [apiKey, channelInput]);

  // Analytics computations
  const totalViews = videos.reduce((s, v) => s + v.views, 0);
  const avgViews = videos.length ? Math.round(totalViews / videos.length) : 0;
  const totalLikes = videos.reduce((s, v) => s + v.likes, 0);

  // Best day analysis
  const dayStats = DAYS.map((d, i) => {
    const dayVids = videos.filter(v => v.dayOfWeek === i);
    return {
      day: DAYS_BN[i],
      avgViews: dayVids.length ? Math.round(dayVids.reduce((s, v) => s + v.views, 0) / dayVids.length) : 0,
      count: dayVids.length,
    };
  });
  const bestDay = [...dayStats].sort((a, b) => b.avgViews - a.avgViews)[0];

  // Best hour analysis
  const hourStats = Array.from({ length: 24 }, (_, i) => {
    const hVids = videos.filter(v => v.hour === i);
    return {
      hour: `${i}:00`,
      avgViews: hVids.length ? Math.round(hVids.reduce((s, v) => s + v.views, 0) / hVids.length) : 0,
      count: hVids.length,
    };
  }).filter(h => h.count > 0);
  const bestHour = [...hourStats].sort((a, b) => b.avgViews - a.avgViews)[0];

  // Top & bottom videos
  const sorted = [...videos].sort((a, b) => b.views - a.views);
  const top5 = sorted.slice(0, 5);
  const bottom5 = sorted.slice(-5).reverse();

  // View prediction (simple moving average of last 10)
  const recent = [...videos].sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt)).slice(0, 10);
  const predictedViews = recent.length ? Math.round(recent.reduce((s, v) => s + v.views, 0) / recent.length * 1.05) : 0;

  // View trend (last 20 videos chronologically)
  const trend = [...videos]
    .sort((a, b) => new Date(a.publishedAt) - new Date(b.publishedAt))
    .slice(-20)
    .map((v, i) => ({ name: `#${i + 1}`, views: v.views, title: v.title.slice(0, 30) }));

  // AI Analysis
  const [aiAnalysis, setAiAnalysis] = useState("");
  const [aiLoading, setAiLoading] = useState(false);

  const getAiAnalysis = async () => {
    setAiLoading(true);
    setAiAnalysis("");
    try {
      const prompt = `তুমি একজন YouTube analytics expert। নিচের channel data দেখে বাংলায় বিশ্লেষণ করো:

Channel: ${channelData?.title}
মোট Videos: ${videos.length}
মোট Views: ${formatNum(totalViews)}
গড় Views/Video: ${formatNum(avgViews)}
Best Upload Day: ${bestDay?.day} (গড় ${formatNum(bestDay?.avgViews)} views)
Best Upload Hour: ${bestHour?.hour} (গড় ${formatNum(bestHour?.avgViews)} views)
Predicted next video views: ${formatNum(predictedViews)}

Top 3 Videos:
${top5.slice(0, 3).map((v, i) => `${i + 1}. "${v.title}" - ${formatNum(v.views)} views`).join("\n")}

Bottom 3 Videos:
${bottom5.slice(0, 3).map((v, i) => `${i + 1}. "${v.title}" - ${formatNum(v.views)} views`).join("\n")}

৩-৫টি পয়েন্টে সহজ বাংলায় বলো:
1. কেন কিছু video বেশি চলছে
2. কেন কিছু video কম চলছে  
3. সবচেয়ে ভালো upload সময়
4. পরের video তে কী করলে ভালো হবে`;

      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 1000,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const data = await res.json();
      const text = data.content?.map(c => c.text || "").join("\n") || "Analysis পাওয়া যায়নি।";
      setAiAnalysis(text);
    } catch (e) {
      setAiAnalysis("AI analysis করতে সমস্যা হয়েছে।");
    }
    setAiLoading(false);
  };

  return (
    <div style={{
      minHeight: "100vh",
      background: "#050505",
      color: "#fff",
      fontFamily: "'Segoe UI', sans-serif",
      padding: "0 0 60px",
    }}>
      {/* Header */}
      <div style={{
        background: "linear-gradient(135deg, #ff0000 0%, #900 100%)",
        padding: "24px 32px",
        display: "flex",
        alignItems: "center",
        gap: 16,
      }}>
        <div style={{ fontSize: 36 }}>▶</div>
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: -0.5 }}>YT Channel Analyzer</div>
          <div style={{ fontSize: 13, opacity: 0.85 }}>YouTube চ্যানেলের সম্পূর্ণ data analysis</div>
        </div>
      </div>

      <div style={{ maxWidth: 960, margin: "0 auto", padding: "32px 20px" }}>

        {/* Input Section */}
        <div style={{
          background: "#111",
          border: "1px solid #222",
          borderRadius: 16,
          padding: 28,
          marginBottom: 28,
        }}>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 20, color: "#ff4444" }}>
            🔑 API Key ও Channel দিন
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <label style={{ fontSize: 12, color: "#888", display: "block", marginBottom: 6 }}>
                YouTube Data API v3 Key
                <a href="https://console.cloud.google.com/" target="_blank" rel="noopener noreferrer"
                  style={{ color: "#ff6666", marginLeft: 8, fontSize: 11 }}>
                  (Google Console থেকে নিন →)
                </a>
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
                placeholder="AIzaSy..."
                style={{
                  width: "100%", background: "#0a0a0a", border: "1px solid #333",
                  borderRadius: 8, padding: "10px 14px", color: "#fff", fontSize: 14, boxSizing: "border-box"
                }}
              />
            </div>
            <div>
              <label style={{ fontSize: 12, color: "#888", display: "block", marginBottom: 6 }}>
                Channel URL, Handle (@name) বা Channel ID
              </label>
              <input
                value={channelInput}
                onChange={e => setChannelInput(e.target.value)}
                placeholder="@channelname অথবা UCxxxxxx অথবা youtube.com/c/name"
                style={{
                  width: "100%", background: "#0a0a0a", border: "1px solid #333",
                  borderRadius: 8, padding: "10px 14px", color: "#fff", fontSize: 14, boxSizing: "border-box"
                }}
              />
            </div>
            {error && (
              <div style={{ color: "#ff6666", fontSize: 13, background: "#ff000011", padding: "10px 14px", borderRadius: 8 }}>
                ⚠️ {error}
              </div>
            )}
            <button
              onClick={fetchAll}
              disabled={loading}
              style={{
                background: loading ? "#333" : "linear-gradient(135deg, #ff0000, #cc0000)",
                border: "none", borderRadius: 10, padding: "12px 24px",
                color: "#fff", fontSize: 15, fontWeight: 700, cursor: loading ? "default" : "pointer",
                transition: "opacity 0.2s", alignSelf: "flex-start",
              }}
            >
              {loading ? "⏳ Analyzing..." : "🔍 Analyze করুন"}
            </button>
          </div>
        </div>

        {step === "result" && channelData && (
          <>
            {/* Channel Info */}
            <div style={{
              background: "#111", border: "1px solid #222", borderRadius: 16,
              padding: 24, marginBottom: 24, display: "flex", alignItems: "center", gap: 20
            }}>
              {channelData.thumbnails?.default?.url && (
                <img src={channelData.thumbnails.default.url} alt="" style={{ width: 72, height: 72, borderRadius: "50%", border: "2px solid #ff4444" }} />
              )}
              <div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{channelData.title}</div>
                <div style={{ color: "#888", fontSize: 13, marginTop: 4 }}>
                  👥 {formatNum(parseInt(channelData.subscriberCount || 0))} Subscribers &nbsp;·&nbsp;
                  🎬 {channelData.videoCount} Videos &nbsp;·&nbsp;
                  👁️ {formatNum(parseInt(channelData.viewCount || 0))} Total Views
                </div>
              </div>
            </div>

            {/* Stat Cards */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginBottom: 24 }}>
              <StatCard label="গড় Views/Video" value={formatNum(avgViews)} sub="সব video এর average" color="#ff4444" />
              <StatCard label="Best Upload Day" value={bestDay?.day || "-"} sub={`গড় ${formatNum(bestDay?.avgViews)} views`} color="#ff8c00" />
              <StatCard label="Best Upload Time" value={bestHour?.hour || "-"} sub={`গড় ${formatNum(bestHour?.avgViews)} views`} color="#00cc88" />
              <StatCard label="Predicted Views" value={formatNum(predictedViews)} sub="পরের video তে সম্ভাব্য" color="#4488ff" />
            </div>

            {/* View Trend */}
            <div style={{ background: "#111", border: "1px solid #222", borderRadius: 16, padding: 24, marginBottom: 24 }}>
              <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 16, color: "#fff" }}>
                📈 View Trend (সর্বশেষ ২০টি Video)
              </div>
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" />
                  <XAxis dataKey="name" stroke="#555" fontSize={11} />
                  <YAxis stroke="#555" fontSize={11} tickFormatter={formatNum} />
                  <Tooltip
                    contentStyle={{ background: "#1a1a1a", border: "1px solid #333", borderRadius: 8 }}
                    formatter={(v, n, p) => [formatNum(v), "Views"]}
                    labelFormatter={(l, d) => d?.[0]?.payload?.title || l}
                  />
                  <Line type="monotone" dataKey="views" stroke="#ff4444" strokeWidth={2.5} dot={{ fill: "#ff4444", r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Best Day & Hour */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 24 }}>
              <div style={{ background: "#111", border: "1px solid #222", borderRadius: 16, padding: 24 }}>
                <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14, color: "#ff8c00" }}>
                  📅 কোন দিন Upload করলে বেশি View?
                </div>
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={dayStats}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" />
                    <XAxis dataKey="day" stroke="#555" fontSize={9} />
                    <YAxis stroke="#555" fontSize={9} tickFormatter={formatNum} />
                    <Tooltip
                      contentStyle={{ background: "#1a1a1a", border: "1px solid #333", borderRadius: 8 }}
                      formatter={v => [formatNum(v), "গড় Views"]}
                    />
                    <Bar dataKey="avgViews" radius={[4, 4, 0, 0]}>
                      {dayStats.map((d, i) => (
                        <Cell key={i} fill={d.day === bestDay?.day ? "#ff8c00" : "#442200"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div style={{ background: "#111", border: "1px solid #222", borderRadius: 16, padding: 24 }}>
                <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14, color: "#00cc88" }}>
                  🕐 কোন সময়ে Upload করলে বেশি View?
                </div>
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={hourStats}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" />
                    <XAxis dataKey="hour" stroke="#555" fontSize={9} />
                    <YAxis stroke="#555" fontSize={9} tickFormatter={formatNum} />
                    <Tooltip
                      contentStyle={{ background: "#1a1a1a", border: "1px solid #333", borderRadius: 8 }}
                      formatter={v => [formatNum(v), "গড় Views"]}
                    />
                    <Bar dataKey="avgViews" radius={[4, 4, 0, 0]}>
                      {hourStats.map((h, i) => (
                        <Cell key={i} fill={h.hour === bestHour?.hour ? "#00cc88" : "#003322"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Top & Bottom Videos */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 24 }}>
              {[{ label: "🏆 সবচেয়ে বেশি চলা Videos", data: top5, color: "#ffd700" },
                { label: "📉 সবচেয়ে কম চলা Videos", data: bottom5, color: "#ff4444" }].map(({ label, data, color }) => (
                <div key={label} style={{ background: "#111", border: "1px solid #222", borderRadius: 16, padding: 20 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14, color }}>{label}</div>
                  {data.map((v, i) => (
                    <div key={v.id} style={{ display: "flex", gap: 10, marginBottom: 12, alignItems: "center" }}>
                      <div style={{ color, fontWeight: 700, fontSize: 13, minWidth: 20 }}>{i + 1}.</div>
                      {v.thumbnail && <img src={v.thumbnail} alt="" style={{ width: 48, height: 34, borderRadius: 4, objectFit: "cover" }} />}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, color: "#ccc", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.title}</div>
                        <div style={{ fontSize: 11, color }}>👁️ {formatNum(v.views)} &nbsp; 👍 {formatNum(v.likes)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            {/* AI Analysis */}
            <div style={{ background: "#111", border: "1px solid #4488ff44", borderRadius: 16, padding: 24 }}>
              <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14, color: "#4488ff" }}>
                🤖 AI Analysis — কেন কম/বেশি View?
              </div>
              {!aiAnalysis && (
                <button
                  onClick={getAiAnalysis}
                  disabled={aiLoading}
                  style={{
                    background: aiLoading ? "#222" : "linear-gradient(135deg, #4488ff, #2255cc)",
                    border: "none", borderRadius: 10, padding: "11px 22px",
                    color: "#fff", fontSize: 14, fontWeight: 700, cursor: aiLoading ? "default" : "pointer",
                  }}
                >
                  {aiLoading ? "⏳ AI বিশ্লেষণ করছে..." : "✨ AI দিয়ে বিশ্লেষণ করুন"}
                </button>
              )}
              {aiAnalysis && (
                <div style={{
                  background: "#0a0a1a", borderRadius: 10, padding: 18,
                  color: "#ccc", fontSize: 14, lineHeight: 1.8, whiteSpace: "pre-wrap"
                }}>
                  {aiAnalysis}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
