/**
 * Ligne « Classement du mois » en haut de l'écran Mini-jeux : toute la ligne
 * ouvre la fenêtre du classement (même présentation qu'AppUser).
 *
 *   <CarteClassementMois onPress={ouvrir} donnees={mois.donnees} />
 *
 * Sous le titre : le 1er avec ses points et le temps restant. Personne de
 * classé : la 1re place est libre. Hors ligne : le temps restant seul.
 */
import React, {useMemo} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useLanguage} from '../../contexts/LanguageContext';
import {useTheme} from '../../contexts/ThemeContext';
import {dirIcon} from '../../lib/rtl';
import {formaterNombre} from '../BandeauClassement';
import {couleursMenuJeux, lignesClassement, texteTempsRestant} from './ClassementMois';

export default function CarteClassementMois({onPress, donnees}) {
  const {t} = useLanguage();
  const {colors, dark} = useTheme();
  const C = useMemo(() => couleursMenuJeux(colors, dark), [colors, dark]);
  const styles = useMemo(() => makeStyles(C), [C]);
  const premier = lignesClassement(donnees)[0];
  const temps = texteTempsRestant(t, donnees?.fin);

  let sousTitre = temps;
  if (premier) {
    const enTete = t('moisTop1Points', {
      nom: premier.moi ? t('moisVous') : String(premier.nom ?? ''),
      points: formaterNombre(premier.points),
    });
    sousTitre = `${enTete} · ${temps}`;
  } else if (donnees) sousTitre = t('moisPlaceLibre');

  return (
    <Pressable
      onPress={onPress}
      style={({pressed}) => [styles.carte, pressed && {opacity: 0.85}]}
      accessibilityRole="button">
      <View style={styles.coupe}>
        <Ionicons name="trophy-outline" size={22} color={C.marque} />
      </View>
      <View style={styles.textes}>
        <Text style={styles.titre} numberOfLines={1}>
          {t('moisTitre')}
        </Text>
        <Text style={styles.sousTitre} numberOfLines={2}>
          {sousTitre}
        </Text>
      </View>
      <Ionicons name={dirIcon('chevron-forward')} size={18} color={C.discret} />
    </Pressable>
  );
}

const makeStyles = C => StyleSheet.create({
  carte: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 12,
    marginBottom: 14, borderRadius: 18, backgroundColor: C.fond, borderWidth: 1, borderColor: C.bord,
  },
  coupe: {
    width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.marqueClair,
  },
  textes: {flex: 1},
  titre: {color: C.texte, fontSize: 16, fontWeight: '800'},
  sousTitre: {color: C.doux, fontSize: 13, lineHeight: 18, marginTop: 1},
});
