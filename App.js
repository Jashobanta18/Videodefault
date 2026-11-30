import React, { useEffect, useState } from "react";
import {
  SafeAreaView, View, Text, TextInput, Pressable, FlatList,
  StyleSheet, Alert, ActivityIndicator, Platform
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import * as MediaLibrary from "expo-media-library";
import { StatusBar } from "expo-status-bar";
import { VideoView, useVideoPlayer } from "expo-video";

const HISTORY_KEY = "videodefault_downloads_v1";
const VIDEO_EXTENSIONS = [".mp4", ".m4v", ".mov", ".webm", ".3gp", ".mkv"];

function filenameFromUrl(raw) {
  try {
    const u = new URL(raw);
    let name = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "video.mp4");
    name = name.replace(/[^\w.-]/g, "_");
    if (!VIDEO_EXTENSIONS.some(ext => name.toLowerCase().endsWith(ext))) name += ".mp4";
    return name.slice(0, 120);
  } catch {
    return `video_${Date.now()}.mp4`;
  }
}

function isHttpUrl(raw) {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch { return false; }
}

function sourceMessage(raw) {
  const u = new URL(raw);
  const host = u.hostname.toLowerCase();
  if (host.includes("youtube.com") || host.includes("youtu.be")) {
    return "YouTube links cannot be downloaded by this app. Use YouTube's official offline feature where available.";
  }
  const path = u.pathname.toLowerCase();
  const looksLikeDirectVideo = VIDEO_EXTENSIONS.some(ext => path.endsWith(ext));
  if ((host.includes("terabox") || host.includes("diskwala")) && !looksLikeDirectVideo) {
    return "This appears to be a website/share page, not a direct video file URL. Use the service's official download option to obtain an authorized direct file link. This app cannot bypass login, sharing, or security restrictions.";
  }
  return null;
}

function VideoPlayer({ uri, onClose }) {
  const player = useVideoPlayer(uri, p => { p.loop = false; p.play(); });
  return (
    <View style={styles.playerWrap}>
      <VideoView player={player} style={styles.player} nativeControls />
      <Pressable style={styles.secondaryButton} onPress={onClose}>
        <Text style={styles.buttonText}>Close player</Text>
      </Pressable>
    </View>
  );
}

export default function App() {
  const [url, setUrl] = useState("");
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("Paste a direct video download link, then press Download.");
  const [playing, setPlaying] = useState(null);

  useEffect(() => {
    AsyncStorage.getItem(HISTORY_KEY).then(value => {
      if (value) setItems(JSON.parse(value));
    }).catch(() => {});
  }, []);

  async function persist(next) {
    setItems(next);
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  }

  async function downloadVideo() {
    const input = url.trim();
    if (!input) return Alert.alert("Paste a link", "Enter a video URL first.");
    if (!isHttpUrl(input)) return Alert.alert("Invalid link", "Use a complete http:// or https:// URL.");
    const note = sourceMessage(input);
    if (note && (input.includes("youtube.com") || input.includes("youtu.be"))) {
      return Alert.alert("Unsupported source", note);
    }
    if (note) {
      Alert.alert("Source limitation", note + "\n\nIf you have an authorized direct file URL, paste that URL instead.");
      return;
    }

    setBusy(true); setProgress(0); setStatus("Connecting...");
    try {
      const root = FileSystem.documentDirectory;
      if (!root) throw new Error("App storage is unavailable on this device.");
      const folder = `${root}videos/`;
      await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
      const filename = `${Date.now()}_${filenameFromUrl(input)}`;
      const destination = folder + filename;
      const task = FileSystem.createDownloadResumable(
        input,
        destination,
        {},
        update => {
          const total = update.totalBytesExpectedToWrite;
          if (total > 0) {
            const pct = Math.min(100, Math.round(update.totalBytesWritten / total * 100));
            setProgress(pct);
            setStatus(`Downloading... ${pct}%`);
          } else {
            setStatus("Downloading...");
          }
        }
      );
      const result = await task.downloadAsync();
      if (!result || result.status < 200 || result.status >= 300) {
        throw new Error(`Download failed (HTTP ${result?.status ?? "unknown"}). The URL may be a webpage, not a direct video file.`);
      }
      const info = await FileSystem.getInfoAsync(destination);
      if (!info.exists || !info.size) throw new Error("The server returned an empty file.");
      const entry = {
        id: String(Date.now()),
        name: filename.replace(/^\d+_/, ""),
        uri: destination,
        size: info.size,
        downloadedAt: new Date().toISOString()
      };
      await persist([entry, ...items]);
      setProgress(100);
      setStatus("Download saved inside VideoDefault.");
      setUrl("");
      Alert.alert("Download complete", "Your video is saved inside the app. Use Save to Gallery if you also want it in your phone gallery.");
    } catch (error) {
      setStatus("Download failed.");
      Alert.alert("Download failed", error?.message || "Check the link and your internet connection.");
    } finally {
      setBusy(false);
    }
  }

  async function saveToGallery(item) {
    try {
      const permission = await MediaLibrary.requestPermissionsAsync(true, ["video"]);
      if (!permission.granted) {
        return Alert.alert("Permission needed", "Allow photo and video access to export this video to Gallery.");
      }
      const asset = await MediaLibrary.createAssetAsync(item.uri);
      Alert.alert("Saved to Gallery", "A copy of the video was saved to your phone's media library.");
    } catch (error) {
      Alert.alert("Could not save", error?.message || "Gallery export failed.");
    }
  }

  async function deleteItem(item) {
    Alert.alert("Delete video?", "This removes the video from VideoDefault storage.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        try { await FileSystem.deleteAsync(item.uri, { idempotent: true }); } catch {}
        await persist(items.filter(x => x.id !== item.id));
        if (playing?.id === item.id) setPlaying(null);
      }}
    ]);
  }

  function readableSize(bytes) {
    if (!bytes) return "Unknown size";
    const mb = bytes / (1024 * 1024);
    return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <FlatList
        data={items}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View>
            <Text style={styles.brand}>VideoDefault</Text>
            <Text style={styles.subtitle}>Your personal video library</Text>
            <View style={styles.card}>
              <Text style={styles.heading}>Download a video</Text>
              <TextInput
                style={styles.input}
                value={url}
                onChangeText={setUrl}
                placeholder="Paste direct video URL here"
                placeholderTextColor="#7D8498"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              <Pressable style={[styles.primaryButton, busy && styles.disabled]} onPress={downloadVideo} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Download</Text>}
              </Pressable>
              {(busy || progress > 0) && (
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progress}%` }]} />
                </View>
              )}
              <Text style={styles.status}>{status}</Text>
              <Text style={styles.hint}>Only direct video file URLs and authorized downloads are supported. Website pages and protected streams may not work.</Text>
            </View>
            {playing && <VideoPlayer uri={playing.uri} onClose={() => setPlaying(null)} />}
            <Text style={styles.sectionTitle}>My videos ({items.length})</Text>
          </View>
        }
        ListEmptyComponent={<Text style={styles.empty}>Your downloaded videos will appear here.</Text>}
        renderItem={({ item }) => (
          <View style={styles.videoCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.videoName} numberOfLines={2}>{item.name}</Text>
              <Text style={styles.meta}>{readableSize(item.size)}</Text>
            </View>
            <View style={styles.actions}>
              <Pressable style={styles.smallButton} onPress={() => setPlaying(item)}>
                <Text style={styles.smallButtonText}>Play</Text>
              </Pressable>
              <Pressable style={styles.smallButton} onPress={() => saveToGallery(item)}>
                <Text style={styles.smallButtonText}>Gallery</Text>
              </Pressable>
              <Pressable style={[styles.smallButton, styles.deleteButton]} onPress={() => deleteItem(item)}>
                <Text style={styles.smallButtonText}>Delete</Text>
              </Pressable>
            </View>
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#090D18" },
  content: { padding: 20, paddingBottom: 40 },
  brand: { color: "#FFFFFF", fontSize: 30, fontWeight: "800", marginTop: 14 },
  subtitle: { color: "#9AA5BC", fontSize: 14, marginTop: 4, marginBottom: 22 },
  card: { backgroundColor: "#151C2E", borderRadius: 20, padding: 18, borderWidth: 1, borderColor: "#27334F" },
  heading: { color: "#FFFFFF", fontSize: 19, fontWeight: "700", marginBottom: 14 },
  input: { backgroundColor: "#0C1323", color: "#FFFFFF", borderRadius: 12, padding: 15, minHeight: 52, borderWidth: 1, borderColor: "#34415F" },
  primaryButton: { backgroundColor: "#536DFE", padding: 16, borderRadius: 12, alignItems: "center", marginTop: 12 },
  disabled: { opacity: 0.6 },
  buttonText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  status: { color: "#D5DDF0", marginTop: 12, fontSize: 13 },
  hint: { color: "#8995AD", marginTop: 9, lineHeight: 18, fontSize: 12 },
  progressTrack: { height: 7, borderRadius: 8, backgroundColor: "#303A53", marginTop: 15, overflow: "hidden" },
  progressFill: { height: 7, backgroundColor: "#42D6A4" },
  sectionTitle: { color: "#FFFFFF", fontSize: 20, fontWeight: "700", marginTop: 26, marginBottom: 12 },
  empty: { color: "#8D98AF", textAlign: "center", marginTop: 28, padding: 20 },
  videoCard: { backgroundColor: "#151C2E", borderRadius: 15, padding: 14, marginBottom: 11, borderWidth: 1, borderColor: "#27334F" },
  videoName: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
  meta: { color: "#929EB6", fontSize: 12, marginTop: 5 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  smallButton: { backgroundColor: "#293858", paddingVertical: 9, paddingHorizontal: 13, borderRadius: 9 },
  smallButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "600" },
  deleteButton: { backgroundColor: "#713044" },
  secondaryButton: { backgroundColor: "#293858", padding: 12, borderRadius: 10, alignItems: "center", marginTop: 10 },
  playerWrap: { backgroundColor: "#151C2E", borderRadius: 16, padding: 10, marginTop: 16 },
  player: { width: "100%", height: 220, backgroundColor: "#000", borderRadius: 10 }
});
