import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  SafeAreaView,
  Modal,
  ActivityIndicator,
  Alert,
  TextInput,
  ScrollView,
  Platform,
  Image,
} from 'react-native';

let AsyncStorage = null;
let Notifications = null;
let ImagePicker = null;

try {
  AsyncStorage = require('@react-native-async-storage/async-storage').default;
} catch (e) {
  AsyncStorage = null;
}

try {
  Notifications = require('expo-notifications');
} catch (e) {
  Notifications = null;
}

try {
  ImagePicker = require('expo-image-picker');
} catch (e) {
  ImagePicker = null;
}

if (Notifications && Notifications.setNotificationHandler) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

const STORAGE_KEY = '@plantmate_ai_state_v3';

const PLANT_ENCYCLOPEDIA = [
  {
    id: 'guide-monstera',
    species: '몬스테라',
    waterGuide: '겉흙이 2~3cm 마르면 흠뻑 급수 (과습 주의)',
    lightGuide: '밝은 간접광 선호, 직사광선 주의',
    tip: '잎 끝이 검게 물러지면 과습 신호일 수 있으니 흙 속 습기를 먼저 확인하세요.',
  },
  {
    id: 'guide-stuckyi',
    species: '스투키',
    waterGuide: '흙이 완전히 마른 뒤 2~4주 간격으로 소량/적정 급수',
    lightGuide: '반음지~간접광, 저광량 적응력 우수',
    tip: '초보자가 가장 쉽게 과습을 겪는 식물 중 하나이므로 흙 상태를 꼭 점검하세요.',
  },
  {
    id: 'guide-rubber',
    species: '고무나무',
    waterGuide: '위쪽 흙이 마르면 화분 밑으로 흐를 만큼 급수',
    lightGuide: '창가 주변 밝은 빛 추천',
    tip: '먼지가 쌓이면 광합성이 떨어지므로 젖은 천으로 잎을 가볍게 닦아주세요.',
  },
];

const INITIAL_PLANTS = [
  {
    id: '1',
    name: '초록이',
    species: '몬스테라',
    location: '거실 창가 (간접광)',
    environment: '간접광',
    lastWateredDays: 5,
    statusTag: '확인 필요',
    todos: [
      {
        id: 't-101',
        title: '흙 2cm 가량 파보기',
        reminderLabel: '오늘 19:00',
        notificationId: null,
        completed: false,
        type: 'check',
        nextWateredDays: 5,
        nextStatusTag: '확인 필요',
      },
    ],
    logs: [
      {
        id: 'l-101',
        time: '10/24 09:00',
        category: '점검',
        text: '흙 상태 점검 · 촉촉함 유지 확인 완료',
      },
      {
        id: 'l-102',
        time: '10/20 14:30',
        category: '등록',
        text: '반려식물 초록이(몬스테라) 추가됨',
      },
    ],
    notes: [
      {
        id: 'n-101',
        time: '10/24 10:15',
        content: '새 잎이 살짝 말려 올라옴. 직사광선 피해서 배치 유지.',
        photoUri: null,
      },
    ],
  },
  {
    id: '2',
    name: '뽀송이',
    species: '스투키',
    location: '책상 옆',
    environment: '반그늘',
    lastWateredDays: 12,
    statusTag: '대기',
    todos: [],
    logs: [
      {
        id: 'l-201',
        time: '10/12 18:00',
        category: '등록',
        text: '반려식물 뽀송이(스투키) 추가됨',
      },
    ],
    notes: [],
  },
];

const REMINDER_OPTIONS = ['오늘 19:00', '내일 09:00', '2일 뒤 10:00', '3일 뒤 10:00'];
const ENV_OPTIONS = ['간접광', '창가 햇빛', '반그늘'];

function formatNow() {
  const d = new Date();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const time = d.toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${month}/${day} ${time}`;
}

function calculatePlantMetrics(plant, soilStatus) {
  const completedTodos = plant.todos.filter((t) => t.completed).length;

  // 과습 위험도 (0~100): 최근 물주기 경과일이 짧고, 촉촉함/반그늘일수록 상승
  let overwaterRisk = 35;
  if (plant.lastWateredDays <= 1) overwaterRisk += 35;
  else if (plant.lastWateredDays <= 3) overwaterRisk += 20;
  else if (plant.lastWateredDays >= 10) overwaterRisk -= 20;

  if (soilStatus === '촉촉함') overwaterRisk += 22;
  else if (soilStatus === '마름') overwaterRisk -= 22;

  if (plant.environment === '반그늘') overwaterRisk += 10;
  else if (plant.environment === '창가 햇빛') overwaterRisk -= 8;

  overwaterRisk = Math.max(8, Math.min(96, overwaterRisk));

  // 케어 컨디션 점수 (0~100): 완료 이력과 상태 태그 반영
  let conditionScore = 62 + completedTodos * 7;
  if (plant.statusTag === '완료') conditionScore += 12;
  else if (plant.statusTag === '확인 필요') conditionScore -= 10;
  if (overwaterRisk >= 75) conditionScore -= 14;

  conditionScore = Math.max(20, Math.min(99, conditionScore));

  const riskLabel =
    overwaterRisk >= 70
      ? '높음 (물주기 주의)'
      : overwaterRisk >= 40
      ? '보통'
      : '낮음';

  return {
    overwaterRisk,
    riskLabel,
    conditionScore,
  };
}

function buildLocalAgentRecommendation(plant, soilStatus, envMode, photoContext) {
  const photoNote = photoContext?.hasPhoto
    ? ` 첨부된 관찰 사진(${photoContext.note || '잎·흙 상태 사진'})도 함께 참고했습니다.`
    : '';

  if (soilStatus === '촉촉함') {
    const reminder = envMode === '반그늘' ? '3일 뒤 10:00' : '2일 뒤 10:00';
    return {
      action: '추가 물주기 보류',
      reason: `${plant.name}(${plant.species})의 흙이 촉촉하고 현재 환경(${envMode})에서 수분 소모가 완만해 과습 위험이 있습니다. 지금은 물을 주지 않고 흙이 마를 때까지 기다리세요.${photoNote}`,
      recommendedReminder: reminder,
      nextWateredDays: plant.lastWateredDays + 1,
      nextStatusTag: '대기',
      type: 'hold',
    };
  }
  if (soilStatus === '마름') {
    return {
      action: '화분 밑으로 흐를 만큼 물 주기',
      reason: `${plant.name}(${plant.species})의 흙이 말라 수분 공급이 필요합니다. 물 준 뒤 받침대에 고인 물은 반드시 비워 과습을 막아 주세요.${photoNote}`,
      recommendedReminder: '오늘 19:00',
      nextWateredDays: 0,
      nextStatusTag: '완료',
      type: 'water',
    };
  }
  return {
    action: '흙 2cm 가량 파보기',
    reason: `겉흙만으로는 현재 습도를 정확히 알기 어렵습니다. 손가락이나 나무젓가락으로 흙을 2cm 깊이로 파서 안쪽 상태를 확인한 뒤 행동을 결정하세요.${photoNote}`,
    recommendedReminder: '오늘 19:00',
    nextWateredDays: plant.lastWateredDays,
    nextStatusTag: '확인 필요',
    type: 'check',
  };
}

export async function requestCarePlanFromServer(payload) {
  const serverUrl = process.env.EXPO_PUBLIC_API_URL;
  if (!serverUrl) {
    return null;
  }

  const response = await fetch(`${serverUrl.replace(/\/$/, '')}/care-plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`서버 응답 오류 (${response.status})`);
  }

  return await response.json();
}

export default function App() {
  const [activeTab, setActiveTab] = useState('home'); // 'home' | 'care' | 'guide' | 'logs'
  const [plants, setPlants] = useState(INITIAL_PLANTS);
  const [selectedPlantId, setSelectedPlantId] = useState('1');
  const [hydrated, setHydrated] = useState(false);

  // 식물 등록 폼 상태
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSpecies, setNewSpecies] = useState('');
  const [newLocation, setNewLocation] = useState('거실 창가');
  const [newEnv, setNewEnv] = useState('간접광');

  // 진단 및 AI 모달 상태
  const [soilStatus, setSoilStatus] = useState('촉촉함');
  const [selectedReminder, setSelectedReminder] = useState('오늘 19:00');
  const [diagnosticPhotoUri, setDiagnosticPhotoUri] = useState(null);
  const [diagnosticObservation, setDiagnosticObservation] = useState('');
  const [loading, setLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [aiRecommendation, setAiRecommendation] = useState(null);
  const [aiSourceLabel, setAiSourceLabel] = useState('AI 케어 에이전트');

  // 할 일 수정 모달 상태
  const [editingTodo, setEditingTodo] = useState(null);
  const [editTodoTitle, setEditTodoTitle] = useState('');
  const [editTodoReminder, setEditTodoReminder] = useState('오늘 19:00');

  // 생장 메모 및 기록 필터 상태
  const [noteInput, setNoteInput] = useState('');
  const [notePhotoUri, setNotePhotoUri] = useState(null);
  const [logFilter, setLogFilter] = useState('전체');

  const careScrollRef = useRef(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        if (Notifications && Notifications.requestPermissionsAsync) {
          await Notifications.requestPermissionsAsync();
        }
        if (AsyncStorage) {
          const saved = await AsyncStorage.getItem(STORAGE_KEY);
          if (saved && mounted) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed.plants) && parsed.plants.length > 0) {
              setPlants(parsed.plants);
              setSelectedPlantId(parsed.selectedPlantId || parsed.plants[0].id);
            }
          }
        }
      } catch (e) {
        // 기본 상태 유지
      } finally {
        if (mounted) setHydrated(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !AsyncStorage) return;
    AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ plants, selectedPlantId })
    ).catch(() => {});
  }, [plants, selectedPlantId, hydrated]);

  const currentPlant =
    plants.find((p) => p.id === selectedPlantId) || plants[0];

  const getTagStyle = (tag) => {
    if (tag === '확인 필요') {
      return { bg: '#FFF4E5', color: '#C65102', border: '#F6C28B' };
    }
    if (tag === '완료') {
      return { bg: '#E6F4EA', color: '#1E7E34', border: '#9AD3AC' };
    }
    return { bg: '#EBF3FA', color: '#1D5B8C', border: '#B3D1EB' };
  };

  const handleSelectPlantAndGoCare = (plantId) => {
    setSelectedPlantId(plantId);
    setActiveTab('care');
  };

  const pickPhotoFromSource = async (mode, target) => {
    if (!ImagePicker) {
      Alert.alert(
        '패키지 안내',
        'expo-image-picker가 설치되지 않았습니다. 터미널에서 npx expo install expo-image-picker를 실행해 주세요.'
      );
      return;
    }

    try {
      let result;
      if (mode === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('권한 필요', '카메라 권한을 허용해 주세요.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [4, 3],
          quality: 0.7,
        });
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('권한 필요', '사진 앨범 접근 권한을 허용해 주세요.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [4, 3],
          quality: 0.7,
        });
      }

      if (!result.canceled && result.assets && result.assets[0]?.uri) {
        const uri = result.assets[0].uri;
        if (target === 'diagnostic') {
          setDiagnosticPhotoUri(uri);
        } else {
          setNotePhotoUri(uri);
        }
      }
    } catch (e) {
      Alert.alert('사진 선택 오류', '사진을 불러오는 중 문제가 발생했습니다.');
    }
  };

  const handleAddPlant = () => {
    if (!newName.trim() || !newSpecies.trim()) {
      Alert.alert('입력 확인', '식물 이름과 품종을 모두 입력해주세요.');
      return;
    }

    const id = String(Date.now());
    const now = formatNow();
    const created = {
      id,
      name: newName.trim(),
      species: newSpecies.trim(),
      location: newLocation.trim() || '실내 공간',
      environment: newEnv,
      lastWateredDays: 0,
      statusTag: '확인 필요',
      todos: [
        {
          id: `t-${Date.now()}`,
          title: '흙 2cm 가량 파보기',
          reminderLabel: '오늘 19:00',
          notificationId: null,
          completed: false,
          type: 'check',
          nextWateredDays: 0,
          nextStatusTag: '확인 필요',
        },
      ],
      logs: [
        {
          id: `l-${Date.now()}`,
          time: now,
          category: '등록',
          text: `반려식물 ${newName.trim()}(${newSpecies.trim()}) 등록 완료`,
        },
      ],
      notes: [],
    };

    setPlants((prev) => [...prev, created]);
    setSelectedPlantId(id);
    setNewName('');
    setNewSpecies('');
    setNewLocation('거실 창가');
    setNewEnv('간접광');
    setShowAddForm(false);
    setActiveTab('care');
  };

  const handleDeletePlant = (plant) => {
    if (plants.length <= 1) {
      Alert.alert('안내', '최소 1개 이상의 반려식물이 있어야 합니다.');
      return;
    }
    Alert.alert(
      '식물 삭제',
      `'${plant.name}(${plant.species})' 식물과 기록을 삭제할까요?`,
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: () => {
            const remaining = plants.filter((p) => p.id !== plant.id);
            setPlants(remaining);
            if (selectedPlantId === plant.id) {
              setSelectedPlantId(remaining[0].id);
            }
          },
        },
      ]
    );
  };

  const handleUpdateEnvironment = (env) => {
    setPlants((prev) =>
      prev.map((p) =>
        p.id === currentPlant.id ? { ...p, environment: env } : p
      )
    );
  };

  const handleGetAiRecommendation = async () => {
    setLoading(true);
    try {
      const recentLogs = currentPlant.logs.slice(0, 5).map((l) => l.text);
      const photoContext = {
        hasPhoto: Boolean(diagnosticPhotoUri),
        note: diagnosticObservation.trim() || '잎·흙 관찰 사진 첨부됨',
      };

      const remotePlan = await requestCarePlanFromServer({
        plant: {
          name: currentPlant.name,
          species: currentPlant.species,
          location: currentPlant.location,
          environment: currentPlant.environment,
          lastWateredDays: currentPlant.lastWateredDays,
          recentLogs,
        },
        soilStatus,
        photoContext,
      });

      if (remotePlan && remotePlan.action && remotePlan.reason) {
        setAiRecommendation({
          action: remotePlan.action,
          reason: remotePlan.reason,
          recommendedReminder: remotePlan.recommendedReminder || selectedReminder,
          nextWateredDays:
            typeof remotePlan.nextWateredDays === 'number'
              ? remotePlan.nextWateredDays
              : currentPlant.lastWateredDays,
          nextStatusTag: remotePlan.nextStatusTag || '대기',
          type: remotePlan.action.includes('물 주기') ? 'water' : 'check',
        });
        setSelectedReminder(remotePlan.recommendedReminder || '오늘 19:00');
        setAiSourceLabel('Gemini AI 중계 서버');
      } else {
        const localPlan = buildLocalAgentRecommendation(
          currentPlant,
          soilStatus,
          currentPlant.environment,
          photoContext
        );
        setAiRecommendation(localPlan);
        setSelectedReminder(localPlan.recommendedReminder);
        setAiSourceLabel('온디바이스 케어 에이전트');
      }
      setModalVisible(true);
    } catch (err) {
      const photoContext = {
        hasPhoto: Boolean(diagnosticPhotoUri),
        note: diagnosticObservation.trim() || '잎·흙 관찰 사진 첨부됨',
      };
      const fallback = buildLocalAgentRecommendation(
        currentPlant,
        soilStatus,
        currentPlant.environment,
        photoContext
      );
      setAiRecommendation(fallback);
      setSelectedReminder(fallback.recommendedReminder);
      setAiSourceLabel('안전 폴백 에이전트 (타임아웃/연결대기)');
      setModalVisible(true);
    } finally {
      setLoading(false);
    }
  };

  const scheduleLocalNotification = async (title, body, reminderLabel) => {
    if (!Notifications || !Notifications.scheduleNotificationAsync) return null;
    try {
      let seconds = 15;
      if (reminderLabel.includes('내일')) seconds = 60 * 60 * 24;
      else if (reminderLabel.includes('2일')) seconds = 60 * 60 * 48;
      else if (reminderLabel.includes('3일')) seconds = 60 * 60 * 72;

      return await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          sound: true,
        },
        trigger:
          Platform.OS === 'android'
            ? { seconds, channelId: 'default' }
            : { seconds },
      });
    } catch (e) {
      return null;
    }
  };

  const cancelScheduledNotification = async (notificationId) => {
    if (!notificationId || !Notifications || !Notifications.cancelScheduledNotificationAsync) {
      return;
    }
    try {
      await Notifications.cancelScheduledNotificationAsync(notificationId);
    } catch (e) {
      // 무시
    }
  };

  const handleApplyPlanToTodo = async () => {
    if (!aiRecommendation) return;

    const now = formatNow();
    const notifId = await scheduleLocalNotification(
      `🌿 ${currentPlant.name} 케어 알림`,
      `${aiRecommendation.action} (${selectedReminder})`,
      selectedReminder
    );

    const newTodo = {
      id: `todo-${Date.now()}`,
      title: aiRecommendation.action,
      reminderLabel: selectedReminder,
      notificationId: notifId,
      completed: false,
      type: aiRecommendation.type || 'check',
      relatedSoil: soilStatus,
      nextWateredDays: aiRecommendation.nextWateredDays,
      nextStatusTag: aiRecommendation.nextStatusTag,
    };

    const attachedPhoto = diagnosticPhotoUri;
    const obsText = diagnosticObservation.trim();

    setPlants((prev) =>
      prev.map((p) => {
        if (p.id !== currentPlant.id) return p;
        const nextNotes = attachedPhoto
          ? [
              {
                id: `n-${Date.now()}`,
                time: now,
                content: obsText || `[진단 사진] ${soilStatus} 상태 점검용 첨부`,
                photoUri: attachedPhoto,
              },
              ...p.notes,
            ]
          : p.notes;

        return {
          ...p,
          statusTag: '대기',
          todos: [newTodo, ...p.todos],
          notes: nextNotes,
          logs: [
            {
              id: `l-${Date.now()}`,
              time: now,
              category: '할 일 생성',
              text: `'${aiRecommendation.action}' 할 일 & ${selectedReminder} 알림 등록${
                attachedPhoto ? ' (사진 첨부)' : ''
              }`,
            },
            ...p.logs,
          ],
        };
      })
    );

    setDiagnosticPhotoUri(null);
    setDiagnosticObservation('');
    setModalVisible(false);
    Alert.alert(
      '할 일 및 알림 생성 완료',
      `'${aiRecommendation.action}'이 할 일 목록에 추가되었습니다. 실제 행동을 마친 뒤 [완료]를 눌러 관리 기록에 저장하세요.`
    );
  };

  const openEditTodoModal = (todo) => {
    setEditingTodo(todo);
    setEditTodoTitle(todo.title);
    setEditTodoReminder(todo.reminderLabel || '오늘 19:00');
  };

  const handleSaveEditedTodo = async () => {
    if (!editingTodo || !editTodoTitle.trim()) return;

    await cancelScheduledNotification(editingTodo.notificationId);
    const newNotifId = await scheduleLocalNotification(
      `🌿 ${currentPlant.name} 케어 알림`,
      `${editTodoTitle.trim()} (${editTodoReminder})`,
      editTodoReminder
    );

    const now = formatNow();
    setPlants((prev) =>
      prev.map((p) => {
        if (p.id !== currentPlant.id) return p;
        return {
          ...p,
          todos: p.todos.map((t) =>
            t.id === editingTodo.id
              ? {
                  ...t,
                  title: editTodoTitle.trim(),
                  reminderLabel: editTodoReminder,
                  notificationId: newNotifId,
                }
              : t
          ),
          logs: [
            {
              id: `l-${Date.now()}`,
              time: now,
              category: '할 일 수정',
              text: `할 일 수정: '${editTodoTitle.trim()}' (${editTodoReminder})`,
            },
            ...p.logs,
          ],
        };
      })
    );

    setEditingTodo(null);
  };

  const handleDeleteTodo = async (todo) => {
    await cancelScheduledNotification(todo.notificationId);
    setPlants((prev) =>
      prev.map((p) => {
        if (p.id !== currentPlant.id) return p;
        return {
          ...p,
          todos: p.todos.filter((t) => t.id !== todo.id),
        };
      })
    );
  };

  const handleCompleteTodo = async (todoId) => {
    const targetTodo = currentPlant.todos.find((t) => t.id === todoId);
    if (!targetTodo || targetTodo.completed) return;

    await cancelScheduledNotification(targetTodo.notificationId);

    const isWatering =
      targetTodo.title.includes('물 주기') || targetTodo.title.includes('물 듬뿍');
    const now = formatNow();

    setPlants((prev) =>
      prev.map((p) => {
        if (p.id !== currentPlant.id) return p;
        const updatedTodos = p.todos.map((t) =>
          t.id === todoId ? { ...t, completed: true, notificationId: null } : t
        );
        const nextDays = isWatering
          ? 0
          : typeof targetTodo.nextWateredDays === 'number'
          ? targetTodo.nextWateredDays
          : p.lastWateredDays;

        return {
          ...p,
          lastWateredDays: nextDays,
          statusTag: '완료',
          todos: updatedTodos,
          logs: [
            {
              id: `l-${Date.now()}`,
              time: now,
              category: isWatering ? '물주기' : '완료',
              text: `수행 완료 · ${targetTodo.title} (이력 저장됨)`,
            },
            ...p.logs,
          ],
        };
      })
    );

    Alert.alert(
      '수행 완료 및 기록 저장',
      `'${targetTodo.title}' 완료 기록이 저장되어 다음 AI 추천에 반영됩니다.`
    );
  };

  const handleAddGrowthNote = () => {
    if (!noteInput.trim() && !notePhotoUri) {
      Alert.alert('입력 확인', '관찰 메모를 적거나 사진을 첨부해 주세요.');
      return;
    }
    const now = formatNow();
    const memoText = noteInput.trim() || '잎·흙 관찰 사진 기록';

    setPlants((prev) =>
      prev.map((p) => {
        if (p.id !== currentPlant.id) return p;
        return {
          ...p,
          notes: [
            {
              id: `n-${Date.now()}`,
              time: now,
              content: memoText,
              photoUri: notePhotoUri,
            },
            ...p.notes,
          ],
          logs: [
            {
              id: `l-${Date.now()}`,
              time: now,
              category: '관찰 메모',
              text: `생장 메모 추가: "${memoText}"${
                notePhotoUri ? ' [사진 포함]' : ''
              }`,
            },
            ...p.logs,
          ],
        };
      })
    );
    setNoteInput('');
    setNotePhotoUri(null);
  };

  const handleResetDemoData = () => {
    Alert.alert(
      '샘플 데이터 초기화',
      '모든 반려식물과 케어 기록을 초기 예시 상태로 되돌릴까요?',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '초기화',
          style: 'destructive',
          onPress: async () => {
            setPlants(INITIAL_PLANTS);
            setSelectedPlantId('1');
            if (AsyncStorage) {
              await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
            }
          },
        },
      ]
    );
  };

  const totalPendingTodos = plants.reduce(
    (acc, p) => acc + p.todos.filter((t) => !t.completed).length,
    0
  );
  const totalCompletedTodos = plants.reduce(
    (acc, p) => acc + p.todos.filter((t) => t.completed).length,
    0
  );
  const allLogs = plants.flatMap((p) =>
    p.logs.map((l) => ({
      ...l,
      plantId: p.id,
      plantName: p.name,
      species: p.species,
    }))
  );
  const filteredLogs = allLogs.filter((item) => {
    if (logFilter === '전체') return true;
    if (logFilter === '물주기') return item.category === '물주기';
    if (logFilter === '완료') {
      return item.category === '완료' || item.category === '물주기';
    }
    return (
      item.category === '점검' ||
      item.category === '등록' ||
      item.category === '관찰 메모'
    );
  });

  const pendingTodos = currentPlant.todos.filter((t) => !t.completed);
  const completedCount = currentPlant.todos.filter((t) => t.completed).length;
  const currentTagStyle = getTagStyle(currentPlant.statusTag);
  const currentMetrics = calculatePlantMetrics(currentPlant, soilStatus);

  return (
    <SafeAreaView style={styles.container}>
      {/* 상단 공통 헤더 */}
      <View style={styles.topHeader}>
        <View>
          <Text style={styles.topBrand}>PlantMate AI 🌿</Text>
          <Text style={styles.topSub}>
            초보 식집사 맞춤 케어 루틴 에이전트
          </Text>
        </View>
        <TouchableOpacity
          style={styles.topActionPill}
          onPress={() => {
            setActiveTab('home');
            setShowAddForm((prev) => !prev);
          }}
        >
          <Text style={styles.topActionPillText}>+ 식물 등록</Text>
        </TouchableOpacity>
      </View>

      {/* 탭 1: 홈 (내 식물 대시보드 + 컨디션/과습 게이지) */}
      {activeTab === 'home' && (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.bannerCard}>
            <Text style={styles.bannerTag}>오늘의 케어 요약</Text>
            <Text style={styles.bannerTitle}>
              등록된 식물 {plants.length}종 · 남은 할 일 {totalPendingTodos}건
            </Text>
            <Text style={styles.bannerDesc}>
              누적 완료 {totalCompletedTodos}건을 달성했어요. 식물을 눌러 흙 상태를
              진단하고 할 일을 만들어 보세요.
            </Text>
          </View>

          {showAddForm && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>🌱 새 반려식물 등록</Text>
              <TextInput
                style={styles.input}
                placeholder="식물 애칭 (예: 새싹이)"
                placeholderTextColor="#8B9E8E"
                value={newName}
                onChangeText={setNewName}
              />
              <TextInput
                style={styles.input}
                placeholder="품종 (예: 몬스테라, 스투키, 고무나무)"
                placeholderTextColor="#8B9E8E"
                value={newSpecies}
                onChangeText={setNewSpecies}
              />
              <TextInput
                style={styles.input}
                placeholder="배치 위치 (예: 거실 창가)"
                placeholderTextColor="#8B9E8E"
                value={newLocation}
                onChangeText={setNewLocation}
              />
              <Text style={styles.sectionLabel}>기본 조명 환경</Text>
              <View style={styles.soilRow}>
                {ENV_OPTIONS.map((env) => (
                  <TouchableOpacity
                    key={env}
                    style={[
                      styles.soilChip,
                      newEnv === env && styles.soilChipActive,
                    ]}
                    onPress={() => setNewEnv(env)}
                  >
                    <Text
                      style={[
                        styles.soilChipText,
                        newEnv === env && styles.soilChipTextActive,
                      ]}
                    >
                      {env}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity style={styles.primaryBtn} onPress={handleAddPlant}>
                <Text style={styles.primaryBtnText}>등록 후 AI 케어로 이동</Text>
              </TouchableOpacity>
            </View>
          )}

          <Text style={styles.sectionHeading}>내 반려식물 컨디션 & 목록</Text>
          {plants.map((plant) => {
            const tStyle = getTagStyle(plant.statusTag);
            const pPending = plant.todos.filter((t) => !t.completed).length;
            const metrics = calculatePlantMetrics(plant, soilStatus);

            return (
              <TouchableOpacity
                key={plant.id}
                style={styles.plantCard}
                onPress={() => handleSelectPlantAndGoCare(plant.id)}
              >
                <View style={styles.plantCardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.plantCardName}>
                      🪴 {plant.name}{' '}
                      <Text style={styles.plantCardSpecies}>
                        · {plant.species}
                      </Text>
                    </Text>
                    <Text style={styles.plantCardMeta}>
                      {plant.location} ({plant.environment}) · 최근 물주기{' '}
                      {plant.lastWateredDays}일 전
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusBadge,
                      {
                        backgroundColor: tStyle.bg,
                        borderColor: tStyle.border,
                      },
                    ]}
                  >
                    <Text style={[styles.statusBadgeText, { color: tStyle.color }]}>
                      {plant.statusTag}
                    </Text>
                  </View>
                </View>

                {/* 컨디션 & 과습 위험도 게이지 */}
                <View style={styles.gaugeBlock}>
                  <View style={styles.gaugeRowHeader}>
                    <Text style={styles.gaugeLabel}>
                      케어 컨디션 점수: {metrics.conditionScore}점
                    </Text>
                    <Text style={styles.gaugeSub}>
                      과습 위험도 {metrics.overwaterRisk}% ({metrics.riskLabel})
                    </Text>
                  </View>
                  <View style={styles.gaugeTrack}>
                    <View
                      style={[
                        styles.gaugeFillGreen,
                        { width: `${metrics.conditionScore}%` },
                      ]}
                    />
                  </View>
                  <View style={[styles.gaugeTrack, { marginTop: 6 }]}>
                    <View
                      style={[
                        styles.gaugeFillRisk,
                        {
                          width: `${metrics.overwaterRisk}%`,
                          backgroundColor:
                            metrics.overwaterRisk >= 70
                              ? '#D84315'
                              : metrics.overwaterRisk >= 40
                              ? '#EF8C1A'
                              : '#2E7D32',
                        },
                      ]}
                    />
                  </View>
                </View>

                <View style={styles.plantCardFooter}>
                  <Text style={styles.plantCardTodoInfo}>
                    할 일 {pPending}건 · 기록 {plant.logs.length}개
                  </Text>
                  <View style={styles.rowGap8}>
                    <TouchableOpacity
                      style={styles.miniOutlineBtn}
                      onPress={() => handleDeletePlant(plant)}
                    >
                      <Text style={styles.miniOutlineBtnText}>삭제</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.miniPrimaryBtn}
                      onPress={() => handleSelectPlantAndGoCare(plant.id)}
                    >
                      <Text style={styles.miniPrimaryBtnText}>상태 진단 →</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* 탭 2: AI 케어 (사진 첨부 진단 · 컨디션 게이지 · 할 일 수정/삭제/알림) */}
      {activeTab === 'care' && (
        <ScrollView
          ref={careScrollRef}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginBottom: 12 }}
          >
            {plants.map((plant) => {
              const active = plant.id === currentPlant.id;
              return (
                <TouchableOpacity
                  key={plant.id}
                  style={[styles.plantPill, active && styles.plantPillActive]}
                  onPress={() => setSelectedPlantId(plant.id)}
                >
                  <Text
                    style={[
                      styles.plantPillText,
                      active && styles.plantPillTextActive,
                    ]}
                  >
                    🪴 {plant.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.mainCard}>
            <View style={styles.plantHeaderTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.plantTitle}>
                  {currentPlant.name}{' '}
                  <Text style={styles.plantSpecies}>({currentPlant.species})</Text>
                </Text>
                <Text style={styles.plantMeta}>
                  📍 {currentPlant.location} · 최근 물주기{' '}
                  {currentPlant.lastWateredDays}일 전
                </Text>
              </View>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor: currentTagStyle.bg,
                    borderColor: currentTagStyle.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusBadgeText,
                    { color: currentTagStyle.color },
                  ]}
                >
                  {currentPlant.statusTag}
                </Text>
              </View>
            </View>

            {/* 선택 식물 컨디션 & 과습 위험도 게이지 */}
            <View style={styles.gaugeBlock}>
              <View style={styles.gaugeRowHeader}>
                <Text style={styles.gaugeLabel}>
                  컨디션 {currentMetrics.conditionScore}점
                </Text>
                <Text style={styles.gaugeSub}>
                  과습 위험도 {currentMetrics.overwaterRisk}% (
                  {currentMetrics.riskLabel})
                </Text>
              </View>
              <View style={styles.gaugeTrack}>
                <View
                  style={[
                    styles.gaugeFillGreen,
                    { width: `${currentMetrics.conditionScore}%` },
                  ]}
                />
              </View>
              <View style={[styles.gaugeTrack, { marginTop: 6 }]}>
                <View
                  style={[
                    styles.gaugeFillRisk,
                    {
                      width: `${currentMetrics.overwaterRisk}%`,
                      backgroundColor:
                        currentMetrics.overwaterRisk >= 70
                          ? '#D84315'
                          : currentMetrics.overwaterRisk >= 40
                          ? '#EF8C1A'
                          : '#2E7D32',
                    },
                  ]}
                />
              </View>
            </View>

            <View style={styles.metricsRow}>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>남은 할 일</Text>
                <Text style={styles.metricValue}>{pendingTodos.length}건</Text>
              </View>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>완료 / 전체 기록</Text>
                <Text style={styles.metricValue}>
                  {completedCount}건 / {currentPlant.logs.length}개
                </Text>
              </View>
            </View>

            <Text style={styles.sectionLabel}>1. 현재 흙 상태 선택</Text>
            <View style={styles.soilRow}>
              {['촉촉함', '마름', '잘 모르겠음'].map((option) => {
                const active = soilStatus === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[styles.soilChip, active && styles.soilChipActive]}
                    onPress={() => setSoilStatus(option)}
                  >
                    <Text
                      style={[
                        styles.soilChipText,
                        active && styles.soilChipTextActive,
                      ]}
                    >
                      {option === '촉촉함'
                        ? '💧 촉촉함'
                        : option === '마름'
                        ? '☀️ 마름'
                        : '❓ 잘 모르겠음'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>2. 실내 조명 환경</Text>
            <View style={styles.soilRow}>
              {ENV_OPTIONS.map((env) => {
                const active = currentPlant.environment === env;
                return (
                  <TouchableOpacity
                    key={env}
                    style={[styles.soilChip, active && styles.soilChipActive]}
                    onPress={() => handleUpdateEnvironment(env)}
                  >
                    <Text
                      style={[
                        styles.soilChipText,
                        active && styles.soilChipTextActive,
                      ]}
                    >
                      {env}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>3. 잎·흙 관찰 사진 첨부 (선택)</Text>
            <View style={styles.photoActionRow}>
              <TouchableOpacity
                style={styles.photoBtn}
                onPress={() => pickPhotoFromSource('album', 'diagnostic')}
              >
                <Text style={styles.photoBtnText}>🖼 앨범에서 선택</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.photoBtn}
                onPress={() => pickPhotoFromSource('camera', 'diagnostic')}
              >
                <Text style={styles.photoBtnText}>📷 카메라 촬영</Text>
              </TouchableOpacity>
            </View>

            {diagnosticPhotoUri && (
              <View style={styles.previewBox}>
                <Image
                  source={{ uri: diagnosticPhotoUri }}
                  style={styles.previewThumb}
                />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.previewBadge}>진단 사진 첨부됨 (hasPhoto: true)</Text>
                  <TextInput
                    style={styles.smallInput}
                    placeholder="예: 잎 끝 갈변·점무늬 관찰됨"
                    placeholderTextColor="#8B9E8E"
                    value={diagnosticObservation}
                    onChangeText={setDiagnosticObservation}
                  />
                  <TouchableOpacity
                    onPress={() => {
                      setDiagnosticPhotoUri(null);
                      setDiagnosticObservation('');
                    }}
                  >
                    <Text style={styles.removePhotoText}>사진 제거</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <Text style={styles.sectionLabel}>4. 알림 희망 시점 선택</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 16 }}
            >
              {REMINDER_OPTIONS.map((slot) => {
                const active = selectedReminder === slot;
                return (
                  <TouchableOpacity
                    key={slot}
                    style={[
                      styles.reminderChip,
                      active && styles.reminderChipActive,
                    ]}
                    onPress={() => setSelectedReminder(slot)}
                  >
                    <Text
                      style={[
                        styles.reminderChipText,
                        active && styles.reminderChipTextActive,
                      ]}
                    >
                      🔔 {slot}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleGetAiRecommendation}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  ✨ AI 맞춤 케어 추천 받기
                </Text>
              )}
            </TouchableOpacity>
          </View>

          {/* 할 일 & 알림 카드 (완료 / 수정 / 삭제) */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>✅ 할 일 & 알림</Text>
              <Text style={styles.helperHint}>행동 후 [완료] → 기록 저장</Text>
            </View>

            {currentPlant.todos.length === 0 ? (
              <Text style={styles.emptyText}>
                등록된 할 일이 없습니다. 위에서 AI 추천을 받아 계획을 적용해 보세요.
              </Text>
            ) : (
              currentPlant.todos.map((todo) => (
                <View
                  key={todo.id}
                  style={[
                    styles.todoItem,
                    todo.completed && styles.todoItemDone,
                  ]}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text
                      style={[
                        styles.todoTitle,
                        todo.completed && styles.todoTitleDone,
                      ]}
                    >
                      {todo.title}
                    </Text>
                    <Text style={styles.todoReminder}>
                      🔔 알림: {todo.reminderLabel}
                      {todo.notificationId && !todo.completed ? ' · 예약됨' : ''}
                    </Text>
                  </View>

                  <View style={styles.todoActions}>
                    {!todo.completed && (
                      <>
                        <TouchableOpacity
                          style={styles.iconActionBtn}
                          onPress={() => openEditTodoModal(todo)}
                        >
                          <Text style={styles.iconActionText}>수정</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.iconActionBtn}
                          onPress={() => handleDeleteTodo(todo)}
                        >
                          <Text style={styles.iconActionText}>삭제</Text>
                        </TouchableOpacity>
                      </>
                    )}

                    {todo.completed ? (
                      <View style={styles.donePill}>
                        <Text style={styles.donePillText}>기록됨</Text>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={styles.completeBtn}
                        onPress={() => handleCompleteTodo(todo.id)}
                      >
                        <Text style={styles.completeBtnText}>완료</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))
            )}
          </View>

          {/* 현재 식물 관리 기록 */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>📋 {currentPlant.name} 관리 기록</Text>
            {currentPlant.logs.map((log) => (
              <View key={log.id} style={styles.logRow}>
                <View style={styles.logDot} />
                <Text style={styles.logText}>
                  [{log.time}] {log.text}
                </Text>
              </View>
            ))}
          </View>
        </ScrollView>
      )}

      {/* 탭 3: 식물 도감 & 사진 생장 메모 */}
      {activeTab === 'guide' && (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              📝 {currentPlant.name} 생장 관찰 메모 & 사진
            </Text>
            <TextInput
              style={styles.input}
              placeholder="예: 새 잎이 펴지고 흙 위쪽이 마르기 시작함"
              placeholderTextColor="#8B9E8E"
              value={noteInput}
              onChangeText={setNoteInput}
            />

            <View style={styles.photoActionRow}>
              <TouchableOpacity
                style={styles.photoBtn}
                onPress={() => pickPhotoFromSource('album', 'note')}
              >
                <Text style={styles.photoBtnText}>🖼 앨범 사진 첨부</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.photoBtn}
                onPress={() => pickPhotoFromSource('camera', 'note')}
              >
                <Text style={styles.photoBtnText}>📷 카메라 촬영</Text>
              </TouchableOpacity>
            </View>

            {notePhotoUri && (
              <View style={styles.previewBox}>
                <Image
                  source={{ uri: notePhotoUri }}
                  style={styles.previewThumb}
                />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.previewBadge}>메모 사진 첨부 준비됨</Text>
                  <TouchableOpacity onPress={() => setNotePhotoUri(null)}>
                    <Text style={styles.removePhotoText}>사진 취소</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleAddGrowthNote}
            >
              <Text style={styles.primaryBtnText}>관찰 메모 저장하기</Text>
            </TouchableOpacity>

            <View style={{ marginTop: 14 }}>
              {currentPlant.notes.length === 0 ? (
                <Text style={styles.emptyText}>
                  아직 저장된 관찰 메모가 없습니다.
                </Text>
              ) : (
                currentPlant.notes.map((n) => (
                  <View key={n.id} style={styles.noteBox}>
                    <Text style={styles.noteTime}>{n.time}</Text>
                    <Text style={styles.noteContent}>{n.content}</Text>
                    {n.photoUri && (
                      <Image
                        source={{ uri: n.photoUri }}
                        style={styles.noteThumbLarge}
                      />
                    )}
                  </View>
                ))
              )}
            </View>
          </View>

          <Text style={styles.sectionHeading}>초보자용 대표 식물 가이드</Text>
          {PLANT_ENCYCLOPEDIA.map((item) => (
            <View key={item.id} style={styles.card}>
              <Text style={styles.guideTitle}>🌱 {item.species}</Text>
              <Text style={styles.guideLine}>• 물주기: {item.waterGuide}</Text>
              <Text style={styles.guideLine}>• 조명: {item.lightGuide}</Text>
              <Text style={styles.guideTip}>💡 초보 팁: {item.tip}</Text>
            </View>
          ))}
        </ScrollView>
      )}

      {/* 탭 4: 기록 & 통계 */}
      {activeTab === 'logs' && (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <Text style={styles.cardTitle}>📊 케어 활동 요약</Text>
            <View style={styles.metricsRow}>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>전체 누적 기록</Text>
                <Text style={styles.metricValue}>{allLogs.length}건</Text>
              </View>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>수행 완료 할 일</Text>
                <Text style={styles.metricValue}>{totalCompletedTodos}건</Text>
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 12 }}
            >
              {['전체', '완료', '물주기', '점검/등록'].map((f) => {
                const active = logFilter === f;
                return (
                  <TouchableOpacity
                    key={f}
                    style={[
                      styles.reminderChip,
                      active && styles.reminderChipActive,
                    ]}
                    onPress={() => setLogFilter(f)}
                  >
                    <Text
                      style={[
                        styles.reminderChipText,
                        active && styles.reminderChipTextActive,
                      ]}
                    >
                      {f}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {filteredLogs.length === 0 ? (
              <Text style={styles.emptyText}>
                선택한 필터에 해당하는 기록이 없습니다.
              </Text>
            ) : (
              filteredLogs.map((item) => (
                <View key={`${item.plantId}-${item.id}`} style={styles.historyCard}>
                  <View style={styles.historyTop}>
                    <Text style={styles.historyPlant}>
                      🪴 {item.plantName} ({item.species})
                    </Text>
                    <Text style={styles.historyTime}>{item.time}</Text>
                  </View>
                  <Text style={styles.historyBody}>{item.text}</Text>
                </View>
              ))
            )}
          </View>

          <TouchableOpacity
            style={styles.resetButton}
            onPress={handleResetDemoData}
          >
            <Text style={styles.resetButtonText}>샘플 데이터 초기화</Text>
          </TouchableOpacity>
        </ScrollView>
      )}

      {/* 하단 4개 탭 내비게이션 */}
      <View style={styles.bottomTabBar}>
        {[
          { key: 'home', label: '홈', icon: '🏡' },
          { key: 'care', label: 'AI 케어', icon: '🤖' },
          { key: 'guide', label: '도감·메모', icon: '📖' },
          { key: 'logs', label: '기록·통계', icon: '📋' },
        ].map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.tabItem, isActive && styles.tabItemActive]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Text style={styles.tabIcon}>{tab.icon}</Text>
              <Text
                style={[styles.tabLabel, isActive && styles.tabLabelActive]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* AI 추천 결과 모달 */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalSource}>{aiSourceLabel}</Text>
            <Text style={styles.modalTitle}>🤖 AI 맞춤 케어 제안</Text>

            {aiRecommendation && (
              <>
                <View style={styles.proposalBox}>
                  <Text style={styles.proposalLabel}>제안 행동</Text>
                  <Text style={styles.proposalAction}>
                    {aiRecommendation.action}
                  </Text>
                  <Text style={styles.proposalReason}>
                    {aiRecommendation.reason}
                  </Text>
                  <Text style={styles.proposalReminder}>
                    설정 예정 알림: {selectedReminder}
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleApplyPlanToTodo}
                >
                  <Text style={styles.primaryBtnText}>
                    계획 적용 ([할 일 + 알림] 생성)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setModalVisible(false)}
                >
                  <Text style={styles.cancelBtnText}>닫기</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* 할 일 수정 & 알림 재설정 모달 */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={Boolean(editingTodo)}
        onRequestClose={() => setEditingTodo(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>✏️ 할 일 수정 & 알림 재설정</Text>
            <TextInput
              style={styles.input}
              value={editTodoTitle}
              onChangeText={setEditTodoTitle}
              placeholder="할 일 제목"
              placeholderTextColor="#8B9E8E"
            />
            <Text style={styles.sectionLabel}>알림 시점 변경</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 16 }}
            >
              {REMINDER_OPTIONS.map((slot) => {
                const active = editTodoReminder === slot;
                return (
                  <TouchableOpacity
                    key={slot}
                    style={[
                      styles.reminderChip,
                      active && styles.reminderChipActive,
                    ]}
                    onPress={() => setEditTodoReminder(slot)}
                  >
                    <Text
                      style={[
                        styles.reminderChipText,
                        active && styles.reminderChipTextActive,
                      ]}
                    >
                      🔔 {slot}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleSaveEditedTodo}
            >
              <Text style={styles.primaryBtnText}>저장 및 알림 업데이트</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={() => setEditingTodo(null)}
            >
              <Text style={styles.cancelBtnText}>취소</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#EDF6EE',
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#1B5E20',
  },
  topBrand: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  topSub: {
    fontSize: 11.5,
    color: '#C8E6C9',
    marginTop: 2,
  },
  topActionPill: {
    backgroundColor: '#E8F5E9',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  topActionPillText: {
    color: '#1B5E20',
    fontWeight: '800',
    fontSize: 12,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 96,
  },
  bannerCard: {
    backgroundColor: '#2E7D32',
    borderRadius: 18,
    padding: 18,
    marginBottom: 14,
  },
  bannerTag: {
    color: '#C8E6C9',
    fontSize: 11.5,
    fontWeight: '700',
    marginBottom: 4,
  },
  bannerTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
  },
  bannerDesc: {
    color: '#E8F5E9',
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 6,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: '#1A2E1D',
    marginBottom: 10,
  },
  plantCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#D6EAD8',
  },
  plantCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  plantCardName: {
    fontSize: 17,
    fontWeight: '800',
    color: '#152617',
  },
  plantCardSpecies: {
    fontSize: 14,
    fontWeight: '600',
    color: '#5A735D',
  },
  plantCardMeta: {
    fontSize: 12,
    color: '#5F7462',
    marginTop: 4,
  },
  gaugeBlock: {
    backgroundColor: '#F6FBF7',
    borderRadius: 12,
    padding: 11,
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#E0EFE2',
  },
  gaugeRowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },
  gaugeLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1D4E22',
  },
  gaugeSub: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#4F6A53',
  },
  gaugeTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: '#E2ECE3',
    overflow: 'hidden',
  },
  gaugeFillGreen: {
    height: '100%',
    backgroundColor: '#2E7D32',
    borderRadius: 999,
  },
  gaugeFillRisk: {
    height: '100%',
    borderRadius: 999,
  },
  plantCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#EEF6EF',
  },
  plantCardTodoInfo: {
    fontSize: 12,
    fontWeight: '700',
    color: '#3D5C40',
  },
  rowGap8: {
    flexDirection: 'row',
    gap: 8,
  },
  miniOutlineBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#C9DFCC',
  },
  miniOutlineBtnText: {
    fontSize: 12,
    color: '#5A735D',
    fontWeight: '700',
  },
  miniPrimaryBtn: {
    backgroundColor: '#2E7D32',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  miniPrimaryBtnText: {
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: '800',
  },
  plantPill: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#B7DFBE',
    marginRight: 8,
  },
  plantPillActive: {
    backgroundColor: '#2E7D32',
    borderColor: '#2E7D32',
  },
  plantPillText: {
    color: '#245A29',
    fontWeight: '700',
    fontSize: 13,
  },
  plantPillTextActive: {
    color: '#FFFFFF',
  },
  mainCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#D6EAD8',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#DCECE0',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#1A2E1D',
    marginBottom: 8,
  },
  helperHint: {
    fontSize: 11.5,
    color: '#4F7754',
    fontWeight: '600',
    marginBottom: 8,
  },
  plantHeaderTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  plantTitle: {
    fontSize: 21,
    fontWeight: '800',
    color: '#152617',
  },
  plantSpecies: {
    fontSize: 15,
    fontWeight: '600',
    color: '#546E58',
  },
  plantMeta: {
    fontSize: 12.5,
    color: '#5F7462',
    marginTop: 4,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    marginLeft: 8,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    marginBottom: 16,
  },
  metricBox: {
    flex: 1,
    backgroundColor: '#F3FAF4',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#DCEEDC',
  },
  metricLabel: {
    fontSize: 11.5,
    color: '#5A735D',
    fontWeight: '600',
  },
  metricValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#1E4622',
    marginTop: 3,
  },
  sectionLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#253B28',
    marginBottom: 8,
  },
  soilRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 14,
  },
  soilChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C9DFCC',
    backgroundColor: '#F9FCF9',
    alignItems: 'center',
  },
  soilChipActive: {
    backgroundColor: '#E3F5E6',
    borderColor: '#2E7D32',
    borderWidth: 1.5,
  },
  soilChipText: {
    fontSize: 12.5,
    color: '#4F6652',
    fontWeight: '600',
  },
  soilChipTextActive: {
    color: '#1B5E20',
    fontWeight: '800',
  },
  photoActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  photoBtn: {
    flex: 1,
    backgroundColor: '#F2F9F3',
    borderWidth: 1,
    borderColor: '#B8D9BC',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  photoBtnText: {
    color: '#1E5623',
    fontWeight: '700',
    fontSize: 12.5,
  },
  previewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7FBF8',
    borderRadius: 12,
    padding: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#D6EAD8',
  },
  previewThumb: {
    width: 68,
    height: 68,
    borderRadius: 10,
  },
  previewBadge: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#2E7D32',
    marginBottom: 4,
  },
  smallInput: {
    borderWidth: 1,
    borderColor: '#C8DEC9',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
    fontSize: 12,
    color: '#1A2E1D',
    marginBottom: 4,
  },
  removePhotoText: {
    fontSize: 11.5,
    color: '#9E3A24',
    fontWeight: '700',
  },
  reminderChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F4F8F4',
    borderWidth: 1,
    borderColor: '#D0E3D3',
    marginRight: 8,
  },
  reminderChipActive: {
    backgroundColor: '#2E7D32',
    borderColor: '#2E7D32',
  },
  reminderChipText: {
    fontSize: 12,
    color: '#3B563E',
    fontWeight: '600',
  },
  reminderChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  primaryBtn: {
    backgroundColor: '#2E7D32',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
  },
  input: {
    borderWidth: 1,
    borderColor: '#C8DEC9',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
    backgroundColor: '#F9FCF9',
    color: '#1A2E1D',
  },
  todoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F6FBF7',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#D8EAD9',
  },
  todoItemDone: {
    backgroundColor: '#F1F4F1',
    opacity: 0.75,
  },
  todoTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1B2E1E',
  },
  todoTitleDone: {
    textDecorationLine: 'line-through',
    color: '#6B7D6D',
  },
  todoReminder: {
    fontSize: 11.5,
    color: '#4F6D53',
    marginTop: 3,
  },
  todoActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  iconActionBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#C5DBC7',
    backgroundColor: '#FFFFFF',
  },
  iconActionText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#3A583D',
  },
  completeBtn: {
    backgroundColor: '#2E7D32',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  completeBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  donePill: {
    backgroundColor: '#DCEADC',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  donePillText: {
    color: '#2A582E',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 13,
    color: '#6C806E',
    lineHeight: 19,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  logDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#388E3C',
    marginTop: 6,
    marginRight: 8,
  },
  logText: {
    flex: 1,
    fontSize: 13,
    color: '#3A4E3D',
    lineHeight: 19,
  },
  noteBox: {
    backgroundColor: '#F4FAF5',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#D7EAD9',
  },
  noteTime: {
    fontSize: 11,
    color: '#5C7760',
    fontWeight: '700',
  },
  noteContent: {
    fontSize: 13.5,
    color: '#1E3321',
    marginTop: 4,
    lineHeight: 19,
  },
  noteThumbLarge: {
    width: '100%',
    height: 165,
    borderRadius: 10,
    marginTop: 8,
  },
  guideTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#1B5E20',
    marginBottom: 6,
  },
  guideLine: {
    fontSize: 13,
    color: '#2B402E',
    marginBottom: 4,
    lineHeight: 19,
  },
  guideTip: {
    fontSize: 12.5,
    color: '#3D6B41',
    fontWeight: '600',
    marginTop: 6,
    lineHeight: 18,
  },
  historyCard: {
    backgroundColor: '#F8FCF8',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#DCECE0',
  },
  historyTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  historyPlant: {
    fontSize: 12,
    fontWeight: '800',
    color: '#245A29',
  },
  historyTime: {
    fontSize: 11.5,
    color: '#6C806E',
  },
  historyBody: {
    fontSize: 13,
    color: '#243827',
    lineHeight: 18,
  },
  resetButton: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#C9DFCC',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  resetButtonText: {
    color: '#5A735D',
    fontWeight: '700',
    fontSize: 13,
  },
  bottomTabBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#D6EAD8',
    paddingVertical: 8,
    paddingBottom: Platform.OS === 'ios' ? 20 : 10,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    borderRadius: 10,
  },
  tabItemActive: {
    backgroundColor: '#EAF6EC',
  },
  tabIcon: {
    fontSize: 17,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#657B68',
    marginTop: 2,
  },
  tabLabelActive: {
    color: '#1B5E20',
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 33, 16, 0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 22,
  },
  modalSource: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#388E3C',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#152617',
    marginBottom: 14,
  },
  proposalBox: {
    backgroundColor: '#F2F9F3',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#CBE5CE',
    marginBottom: 16,
  },
  proposalLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#4F6F53',
  },
  proposalAction: {
    fontSize: 17,
    fontWeight: '800',
    color: '#1B5E20',
    marginTop: 3,
    marginBottom: 8,
  },
  proposalReason: {
    fontSize: 13,
    color: '#334736',
    lineHeight: 19,
  },
  proposalReminder: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2E7D32',
    marginTop: 10,
  },
  cancelBtn: {
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  cancelBtnText: {
    fontSize: 13,
    color: '#6C7F6E',
    fontWeight: '600',
  },
});
