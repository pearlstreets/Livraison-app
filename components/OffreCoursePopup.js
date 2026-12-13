import React, { useContext, useEffect } from 'react';
import { Modal, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import OrderCard from './OrderCard';
import { annoncerCourse, cleAnnonce } from '../services/sonCourse';

// Fenêtre « Nouvelle course » façon Uber Eats (05/11/2026) : la carte de
// course monte du bas et se pose sur la carte, au même style que les courses
// affichées sur la carte, avec une vibration et un son. Toucher la carte
// autour ferme la fenêtre sans refuser : la course reste sur la carte.
const DUREE_FENETRE_MS = 30000;

export default function OffreCoursePopup({ order, onAccept, onDecline, onOpen, onClose }) {
  const insets = useSafeAreaInsets();
  // La fenêtre se pose 16 pt au-dessus de la barre d'onglets, jamais collée
  // ni par-dessus (hauteur réelle de la barre, encoche comprise).
  const barreOnglets = useContext(BottomTabBarHeightContext);
  const basFenetre = (barreOnglets || insets.bottom) + 16;

  // Sans réponse, la fenêtre se referme seule (la course reste sur la carte)
  // et laisse la place à la demande suivante. Une offre chronométrée par le
  // serveur garde son propre compte à rebours (refus automatique).
  useEffect(() => {
    if (!order || order.offerExpiresAt) return undefined;
    const minuteur = setTimeout(onClose, DUREE_FENETRE_MS);
    return () => clearTimeout(minuteur);
  }, [order, onClose]);

  // Vibration et son de la course (réglage « Son de nouvelle course »
  // respecté), une seule fois par course : déjà joués si la course a été
  // annoncée sur une autre page ou par sa push (services/sonCourse.js).
  useEffect(() => {
    if (!order) return;
    annoncerCourse(cleAnnonce(order));
  }, [order]);

  return (
    <Modal visible={!!order} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[s.fond, { paddingBottom: basFenetre }]} onPress={onClose}>
        <Pressable onPress={() => {}}>
          {order ? (
            <OrderCard
              order={order}
              onAccept={(o) => { onClose(); return onAccept(o); }}
              onDecline={(o) => { onClose(); onDecline(o); }}
              onOpen={(o) => { onClose(); onOpen(o); }}
            />
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  fond: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 16 },
});
