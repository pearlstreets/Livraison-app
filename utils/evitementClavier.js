// Corrige le KeyboardAvoidingView de React Native dans toute l'app : ses méthodes
// sont remplacées une fois, au chargement de ce fichier par App.js.
//
// Celui d'origine anime sa marge avec LayoutAnimation, sans effet dès que
// Reanimated est chargé (ReanimatedModuleProxy.cpp,
// `setAnimationDelegate`) : l'écran sautait d'un
// coup pendant que le clavier glissait (user 02/01/2027). Tout son calcul est
// gardé, seule la marge est animée autrement. Android et web : rien ne change.
import React, { useLayoutEffect } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

// Course du clavier iOS, relevée image par image : ressort sans rebond.
const RAIDEUR = 9.2;
const courbeClavier = u => {
  'worklet';
  const reste = x => (1 + x) * Math.exp(-x);
  return (1 - reste(RAIDEUR * u)) / (1 - reste(RAIDEUR));
};

// Dernier départ du clavier : ce qui change pendant sa course le suit.
let depart = 0;
let duree = 0;
const noterClavier = e => {
  const d = Platform.OS === 'ios' && e?.duration > 10 ? e.duration : 0;
  // iOS annonce le même mouvement deux fois (Show et ChangeFrame).
  if (d && d === duree && Date.now() - depart < 50) return;
  depart = Date.now();
  duree = d;
};

// Réglage `withTiming` pour finir avec le clavier, null hors de sa course.
const reglageClavier = () => {
  const reste = duree - (Date.now() - depart);
  if (!duree || reste <= 0) return null;
  // Le clavier glisse même avec « Réduire les animations » : on le suit.
  return {duration: Math.max(reste, 120), easing: courbeClavier, reduceMotion: ReduceMotion.Never};
};

const MargeAnimee = ({ vue, bas, style, ...props }) => {
  const marge = useSharedValue(bas);
  useLayoutEffect(() => {
    const reglage = reglageClavier();
    marge.value = reglage ? withTiming(bas, reglage) : bas;
  }, [bas, marge]);
  const anime = useAnimatedStyle(() => ({ paddingBottom: marge.value }));
  return <Animated.View ref={vue} {...props} style={[style, anime]} />;
};

const proto = KeyboardAvoidingView?.prototype;
if (Platform.OS === 'ios' && proto?.render && !proto._glisseAvecClavier) {
  proto._glisseAvecClavier = true;
  const { componentDidMount, componentWillUnmount, render } = proto;

  proto.componentDidMount = function () {
    // Avant l'écoute d'origine : la durée est connue quand la marge change.
    this._suivi = ['keyboardWillShow', 'keyboardWillHide'].map((nom) =>
      Keyboard.addListener(nom, noterClavier)
    );
    componentDidMount.call(this);
  };

  proto.componentWillUnmount = function () {
    this._suivi?.forEach((a) => a.remove());
    componentWillUnmount.call(this);
  };

  proto.render = function () {
    if (this.props.behavior !== 'padding') return render.call(this);
    const {
      behavior: _b,
      contentContainerStyle: _c,
      keyboardVerticalOffset: _k,
      enabled = true,
      onLayout: _o,
      ...props
    } = this.props;
    return (
      <MargeAnimee
        vue={this.viewRef}
        bas={enabled === true ? this.state.bottom : 0}
        onLayout={this._onLayout}
        {...props}
      />
    );
  };
}
