// PocketAgent — root: hand-rolled navigation (tabs + full-screen chat + modals).

import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSettings } from './src/store/settings';
import { useSessions } from './src/store/sessions';
import { createSession } from './src/store/runner';
import { usePalette } from './src/ui/theme';
import ApprovalSheet from './src/ui/components/ApprovalSheet';
import ChatScreen from './src/ui/screens/Chat';
import FilesScreen from './src/ui/screens/Files';
import ModelsScreen from './src/ui/screens/Models';
import SessionsScreen from './src/ui/screens/Sessions';
import SettingsScreen from './src/ui/screens/Settings';
import SkillsScreen from './src/ui/screens/Skills';

type Tab = 'sessions' | 'files' | 'skills' | 'settings';

const TABS: { id: Tab; icon: string; label: string }[] = [
  { id: 'sessions', icon: '💬', label: 'Chats' },
  { id: 'files', icon: '📁', label: 'Files' },
  { id: 'skills', icon: '📚', label: 'Skills' },
  { id: 'settings', icon: '⚙️', label: 'Settings' },
];

export default function App() {
  const p = usePalette();
  const theme = useSettings((s) => s.theme);
  const [tab, setTab] = useState<Tab>('sessions');
  const [chatId, setChatId] = useState<string | null>(null);
  const [modelsFor, setModelsFor] = useState<'default' | 'session' | null>(null);
  const sessions = useSessions((s) => s.sessions);
  const patchSession = useSessions((s) => s.patch);

  const openChat = (id: string) => setChatId(id);
  const openNewChat = () => {
    const id = createSession();
    setChatId(id);
  };

  const activeSession = chatId ? sessions[chatId] : undefined;

  return (
    <View style={[styles.root, { backgroundColor: p.bg }]}>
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

        {/* bottom tab bar */}
        <View style={[styles.tabBar, { backgroundColor: p.bg2, borderTopColor: p.border }]}>
          {TABS.map((t) => {
            const on = tab === t.id;
            return (
              <Pressable key={t.id} onPress={() => setTab(t.id)} style={styles.tabItem}>
                <Text style={{ fontSize: 19, opacity: on ? 1 : 0.55 }}>{t.icon}</Text>
                <Text
                  style={{
                    fontSize: 10.5,
                    marginTop: 2,
                    color: on ? p.accent : p.sub,
                    fontWeight: on ? '700' : '500',
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* models modal */}
      <ModelsScreen
        visible={modelsFor !== null}
        mode={modelsFor === 'default' ? 'default' : 'session'}
        selected={modelsFor === 'default' ? useSettings.getState().defaultModel : activeSession?.model}
        onSelect={(id) => {
          if (modelsFor === 'default') {
            useSettings.getState().set({ defaultModel: id });
          } else if (activeSession) {
            patchSession(activeSession.id, { model: id });
          }
        }}
        onClose={() => setModelsFor(null)}
      />

      {/* global approval sheet (chat hosts its own too — harmless duplicate if closed) */}
      {chatId && null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingBottom: 20,
    paddingTop: 9,
  },
  tabItem: { flex: 1, alignItems: 'center' },
});
