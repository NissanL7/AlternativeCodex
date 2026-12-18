// PocketAgent v2 — Liquid Glass shell: glow backdrop + floating glass tab capsule.

import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSessions } from './src/store/sessions';
import { createSession } from './src/store/runner';
import { useSettings } from './src/store/settings';
import { R, usePalette } from './src/ui/theme';
import { Glass, GlowBackdrop, Icon, GradientButton, type IconName } from './src/ui/glass';
import ChatScreen from './src/ui/screens/Chat';
import FilesScreen from './src/ui/screens/Files';
import ModelsScreen from './src/ui/screens/Models';
import SessionsScreen from './src/ui/screens/Sessions';
import SettingsScreen from './src/ui/screens/Settings';
import SkillsScreen from './src/ui/screens/Skills';

type Tab = 'sessions' | 'files' | 'skills' | 'settings';

const TABS: { id: Tab; icon: IconName; iconActive: IconName; label: string }[] = [
  { id: 'sessions', icon: 'chatbubbles-outline', iconActive: 'chatbubbles', label: 'Chats' },
  { id: 'files', icon: 'folder-open-outline', iconActive: 'folder-open', label: 'Files' },
  { id: 'skills', icon: 'book-outline', iconActive: 'book', label: 'Skills' },
  { id: 'settings', icon: 'settings-outline', iconActive: 'settings', label: 'Settings' },
];

function AppInner() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const theme = useSettings((s) => s.theme);
  const [tab, setTab] = useState<Tab>('sessions');
  const [chatId, setChatId] = useState<string | null>(null);
  const [modelsFor, setModelsFor] = useState<'default' | 'session' | null>(null);
  const sessions = useSessions((s) => s.sessions);
  const patchSession = useSessions((s) => s.patch);
  const defaultModel = useSettings((s) => s.defaultModel);

  const openChat = (id: string) => setChatId(id);
  const openNewChat = () => setChatId(createSession());
  const activeSession = chatId ? sessions[chatId] : undefined;

  return (
    <View style={[styles.root, { backgroundColor: p.bg }]}>
      <GlowBackdrop />
      <StatusBar style={theme === 'light' ? 'dark' : 'light'} />

      {/* full-screen chat overlay */}
      {chatId && (
        <View style={StyleSheet.absoluteFill}>
          <ChatScreen
            sessionId={chatId}
            onBack={() => setChatId(null)}
            onOpenModels={() => setModelsFor('session')}
            onOpenSettings={() => {
              setChatId(null);
              setTab('settings');
            }}
            onNewSession={openNewChat}
          />
        </View>
      )}

      {/* tab screens */}
      <View style={[StyleSheet.absoluteFill, { display: chatId ? 'none' : 'flex' }]}>
        <View style={{ flex: 1 }}>
          {tab === 'sessions' && <SessionsScreen onOpen={openChat} />}
          {tab === 'files' && <FilesScreen />}
          {tab === 'skills' && <SkillsScreen />}
          {tab === 'settings' && <SettingsScreen onOpenModels={() => setModelsFor('default')} />}
        </View>

        {/* floating glass tab capsule */}
        <View style={[styles.tabWrap, { paddingBottom: 10 + insets.bottom }]} pointerEvents="box-none">
          <Glass radius={R.xl} strong glow contentStyle={styles.tabBar}>
            {TABS.map((t) => {
              const on = tab === t.id;
              return (
                <Pressable key={t.id} onPress={() => setTab(t.id)} style={styles.tabItem}>
                  <View
                    style={[
                      styles.tabIcon,
                      on && { backgroundColor: p.tabActive, borderColor: p.accent, borderWidth: StyleSheet.hairlineWidth },
                    ]}
                  >
                    <Icon name={on ? t.iconActive : t.icon} size={19} color={on ? p.accent : p.sub} />
                  </View>
                  <Text
                    style={{
                      fontSize: 9.5,
                      marginTop: 3,
                      color: on ? p.accent : p.faint,
                      fontWeight: on ? '700' : '500',
                      letterSpacing: 0.3,
                    }}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </Glass>
        </View>
      </View>

      {/* new-session FAB (sessions tab only, hidden in chat) */}
      {tab === 'sessions' && !chatId && (
        <View style={[styles.fabWrap, { bottom: 92 + insets.bottom }]} pointerEvents="box-none">
          <GradientButton size={54} onPress={openNewChat}>
            <Icon name="add" size={26} color="#fff" />
          </GradientButton>
        </View>
      )}

      {/* models modal */}
      <ModelsScreen
        visible={modelsFor !== null}
        mode={modelsFor === 'default' ? 'default' : 'session'}
        selected={modelsFor === 'default' ? defaultModel : activeSession?.model}
        onSelect={(id) => {
          if (modelsFor === 'default') useSettings.getState().set({ defaultModel: id });
          else if (activeSession) patchSession(activeSession.id, { model: id });
        }}
        onClose={() => setModelsFor(null)}
      />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppInner />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  tabBar: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 9, gap: 4 },
  tabItem: { width: 68, alignItems: 'center' },
  tabIcon: {
    width: 40,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: 'transparent',
  },
  fabWrap: { position: 'absolute', right: 20 },
});
