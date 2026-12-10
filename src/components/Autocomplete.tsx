import Feather from '@expo/vector-icons/Feather';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
} from 'react-native';
import { formatTitleCase } from '../domain';
import { colors } from '../styles';

type Props = {
  label: string;
  value: string;
  options: string[];
  placeholder: string;
  onChange: (value: string) => void;
  keyboardType?: KeyboardTypeOptions;
  accessibilityLabel?: string;
};

export function Autocomplete({
  label,
  value,
  options,
  placeholder,
  onChange,
  keyboardType = 'default',
  accessibilityLabel,
}: Props) {
  const [focused, setFocused] = useState(false);
  const suggestions = useMemo(() => {
    const query = value.trim().toLowerCase();
    return [...new Set(options.map(formatTitleCase))]
      .filter((option) => option.toLowerCase().includes(query))
      .filter((option) => option.toLowerCase() !== query);
  }, [options, value]);
  const showSuggestions = focused && suggestions.length > 0;

  return (
    <View style={[styles.field, showSuggestions && styles.fieldOpen]}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputWrap}>
        <TextInput
          accessibilityLabel={accessibilityLabel ?? label}
          autoCapitalize={keyboardType === 'default' ? 'words' : 'none'}
          keyboardType={keyboardType}
          onBlur={() => setTimeout(() => setFocused(false), 120)}
          onChangeText={(text) => onChange(formatTitleCase(text))}
          onFocus={() => setFocused(true)}
          onSubmitEditing={() => setFocused(false)}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          returnKeyType="done"
          style={styles.input}
          value={formatTitleCase(value)}
        />
        <Feather color={colors.muted} name="chevron-down" size={16} />
      </View>
      {showSuggestions && (
        <View style={styles.suggestions}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
            style={styles.suggestionList}
          >
            {suggestions.map((suggestion) => (
              <Pressable
                accessibilityRole="button"
                key={suggestion}
                onPress={() => {
                  onChange(suggestion);
                  setFocused(false);
                }}
                style={({ pressed }) => [styles.suggestion, pressed && styles.suggestionPressed]}
              >
                <Text style={styles.suggestionText}>{suggestion}</Text>
                <Feather color={colors.muted} name="arrow-up-left" size={14} />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flex: 1,
    minWidth: 0,
    position: 'relative',
    zIndex: 1,
  },
  fieldOpen: {
    zIndex: 100,
  },
  label: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.4,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  inputWrap: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderColor: 'rgba(232,237,221,0.14)',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 50,
    paddingHorizontal: 14,
  },
  input: {
    color: colors.cream,
    flex: 1,
    fontSize: 16,
    minWidth: 0,
    paddingVertical: 12,
  },
  suggestions: {
    backgroundColor: '#202a25',
    borderColor: 'rgba(232,237,221,0.16)',
    borderRadius: 12,
    borderWidth: 1,
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    right: 0,
    top: 78,
    zIndex: 110,
    elevation: 20,
  },
  suggestionList: {
    maxHeight: 210,
  },
  suggestion: {
    alignItems: 'center',
    borderBottomColor: 'rgba(232,237,221,0.08)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 42,
    paddingHorizontal: 14,
  },
  suggestionPressed: {
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  suggestionText: {
    color: colors.cream,
    fontSize: 13,
  },
});
